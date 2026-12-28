import { useCallback, useEffect, useRef, useState, type DragEvent, type RefObject } from "react";
import { createPortal } from "react-dom";
import { ImageOff, ImagePlus, X } from "lucide-react";
import { toast } from "sonner";
import { MAX_CAPTURAS, borrarCapturas, enlaceCaptura, enlaceConocido, esImagen, prepararCaptura, type Captura, type CapturaLista } from "@/lib/funny-capturas";
import "./funny-capturas.css";

/* Capturas para Funny (28-12-2026): adjuntar, pegar con Ctrl/⌘ V o arrastrar; se ven en pequeño antes de enviar y
   dentro del mensaje, y se amplían con un clic. Lo usan /ia y «Editar con Funny». */

export function useCapturas() {
  const [caps, setCaps] = useState<CapturaLista[]>([]);
  const [preparando, setPreparando] = useState(0);
  const lista = useRef<CapturaLista[]>([]), enMarcha = useRef(0);
  const pon = (l: CapturaLista[]) => { lista.current = l; setCaps(l); };

  const anadir = useCallback(async (files: File[]) => {
    const hueco = MAX_CAPTURAS - lista.current.length - enMarcha.current;
    if (files.length > hueco) toast.error(`Como mucho ${MAX_CAPTURAS} capturas por mensaje.`);
    const van = files.slice(0, Math.max(0, hueco));
    if (!van.length) return;
    enMarcha.current += van.length; setPreparando(enMarcha.current);
    const listas = await Promise.all(van.map(prepararCaptura));
    enMarcha.current -= van.length; setPreparando(enMarcha.current);
    const buenas = listas.filter((x): x is CapturaLista => !("error" in x));
    const mala = listas.find((x): x is { error: string } => "error" in x);
    if (mala) toast.error(mala.error);
    if (buenas.length) pon([...lista.current, ...buenas]);
  }, []);
  const quitar = useCallback((id: string) => {
    const c = lista.current.find((x) => x.id === id);
    if (c?.path) void borrarCapturas([c.path]); else if (c) URL.revokeObjectURL(c.url);
    pon(lista.current.filter((x) => x.id !== id));
  }, []);
  const vaciar = useCallback(() => pon([]), []);
  const devolver = useCallback((l: CapturaLista[]) => pon(l), []);
  return { caps, preparando, anadir, quitar, vaciar, devolver };
}

/** Pegar una captura con el cursor en el cuadro (o en ningún sitio). Si lo copiado también es texto, manda el texto. */
export function usePegarCapturas(caja: RefObject<HTMLElement>, onImagenes: (f: File[]) => void) {
  const fn = useRef(onImagenes);
  fn.current = onImagenes;
  useEffect(() => {
    const pega = (e: ClipboardEvent) => {
      const en = e.target as HTMLElement | null;
      if (e.defaultPrevented || !caja.current || (en !== caja.current && en?.closest?.("input, textarea, select, [contenteditable]"))) return;
      if (document.querySelector('[role="dialog"]')) return;
      const im = Array.from(e.clipboardData?.files || []).filter(esImagen);
      if (!im.length || e.clipboardData?.getData("text/plain")?.trim()) return;
      e.preventDefault(); fn.current(im); caja.current.focus();
    };
    document.addEventListener("paste", pega);
    return () => document.removeEventListener("paste", pega);
  }, [caja]);
}

/** Arrastrar archivos encima de toda la zona. */
export function useSoltar(onArchivos: (f: File[]) => void) {
  const [encima, setEncima] = useState(false);
  const n = useRef(0);
  const trae = (e: DragEvent) => Array.from(e.dataTransfer?.types || []).includes("Files");
  const props = {
    onDragEnter: (e: DragEvent) => { if (!trae(e)) return; e.preventDefault(); n.current++; setEncima(true); },
    onDragOver: (e: DragEvent) => { if (trae(e)) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; } },
    onDragLeave: (e: DragEvent) => { if (!trae(e)) return; n.current = Math.max(0, n.current - 1); if (!n.current) setEncima(false); },
    onDrop: (e: DragEvent) => { if (!trae(e)) return; e.preventDefault(); n.current = 0; setEncima(false); onArchivos(Array.from(e.dataTransfer.files)); },
  };
  return { encima, props };
}

export function SoltarAqui({ children }: { children: string }) {
  return <div className="fc-suelta" aria-hidden="true"><div><ImagePlus className="h-7 w-7" /><b>{children}</b></div></div>;
}

/** Las que van a salir con el próximo mensaje. */
export function MiniCapturas({ caps, preparando, onQuitar }: { caps: CapturaLista[]; preparando: number; onQuitar: (id: string) => void }) {
  const [ver, setVer] = useState<string | null>(null);
  if (!caps.length && !preparando) return null;
  return (
    <div className="fc-minis" data-testid="funny-capturas">
      {caps.map((c, i) => (
        <span key={c.id} className="fc-mini">
          <button type="button" className="v" onClick={() => setVer(c.url)} aria-label={`Ver la captura ${i + 1}`}><img src={c.url} alt="" /></button>
          <button type="button" className="q" onClick={() => onQuitar(c.id)} aria-label={`Quitar la captura ${i + 1}`}><X className="h-3 w-3" strokeWidth={3} /></button>
        </span>
      ))}
      {Array.from({ length: preparando }, (_, i) => <span key={`p${i}`} className="fc-mini carga" role="status" aria-label="Preparando la captura" />)}
      {ver && <Ampliada url={ver} onClose={() => setVer(null)} />}
    </div>
  );
}

/** Las que ya van dentro de un mensaje. */
export function CapturasMsg({ imagenes }: { imagenes: Captura[] }) {
  const [ver, setVer] = useState<string | null>(null);
  return (
    <div className={`fc-msg${imagenes.length > 1 ? " varias" : ""}`}>
      {imagenes.map((c, i) => <Una key={c.path} c={c} n={i + 1} sola={imagenes.length === 1} onVer={setVer} />)}
      {ver && <Ampliada url={ver} onClose={() => setVer(null)} />}
    </div>
  );
}

function Una({ c, n, sola, onVer }: { c: Captura; n: number; sola: boolean; onVer: (url: string) => void }) {
  const [url, setUrl] = useState<string | null>(() => enlaceConocido(c.path));
  const [falta, setFalta] = useState(false);
  useEffect(() => {
    if (url) return;
    let vivo = true;
    enlaceCaptura(c.path).then((u) => { if (vivo) { if (u) setUrl(u); else setFalta(true); } }, () => { if (vivo) setFalta(true); });
    return () => { vivo = false; };
  }, [c.path, url]);
  // El hueco ya tiene su forma: al cargar la imagen no salta la conversación.
  const forma = sola && c.w && c.h ? { aspectRatio: `${c.w} / ${c.h}`, width: `min(100%, ${Math.round(Math.min(360, (300 * c.w) / c.h))}px)` } : undefined;
  if (falta) return <span className="fc-una falta" style={forma}><ImageOff className="h-5 w-5" />No se puede abrir</span>;
  return (
    <button type="button" className="fc-una" style={forma} disabled={!url} onClick={() => url && onVer(url)} aria-label={`Ampliar la captura ${n}`}>
      {url && <img src={url} alt={`Captura ${n}`} onError={() => setFalta(true)} />}
    </button>
  );
}

function Ampliada({ url, onClose }: { url: string; onClose: () => void }) {
  const cierra = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const antes = document.activeElement as HTMLElement | null;
    cierra.current?.focus();
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") { e.stopPropagation(); onClose(); } else if (e.key === "Tab") { e.preventDefault(); cierra.current?.focus(); } };
    document.addEventListener("keydown", k, true);
    return () => { document.removeEventListener("keydown", k, true); antes?.focus?.(); };
  }, [onClose]);
  return createPortal(
    <div className="fc-grande" role="dialog" aria-modal="true" aria-label="Captura ampliada" onClick={onClose}>
      <img src={url} alt="Captura ampliada" onClick={(e) => e.stopPropagation()} />
      <button ref={cierra} type="button" onClick={onClose} aria-label="Cerrar la captura"><X className="h-5 w-5" /></button>
    </div>, document.body);
}
