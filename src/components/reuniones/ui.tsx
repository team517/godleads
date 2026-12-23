/* Piezas pequeñas de Reuniones: iconos, vídeos, caras, contadores e interruptores del diseño. */
import { useEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import type { Face, Home, MemberInfo } from "@/lib/booking-api";
import { realName, type MeetItem } from "../../../supabase/functions/_shared/booking";
import type { LinkType } from "../../../supabase/functions/_shared/booking-links";
import { IC, type Icon } from "./icons";
import "./reuniones.css";

export const GCAL = "/brand/google-calendar-icon.png", MEET = "/brand/google-meet.svg", GMAIL = "/brand/gmail.png", FUNNY = "/brand/funny-app-icon.webp";
export const TYPE_LOOK: Record<LinkType, { icon: Icon; bg: string }> = {
  turnos: { icon: "turn", bg: "linear-gradient(135deg,#1D33FD,#6A1BFD)" }, uno: { icon: "user", bg: "linear-gradient(135deg,#0E7FC2,#1D33FD)" }, resp: { icon: "split", bg: "linear-gradient(135deg,#0E7FC2,#6A1BFD)" },
  equipo: { icon: "users", bg: "linear-gradient(135deg,#6A1BFD,#C026D3)" }, grupo: { icon: "video", bg: "linear-gradient(135deg,#A21CC4,#D001FB)" },
};

export function Ic({ n, s = 16, w = 2 }: { n: Icon; s?: number; w?: number }) {
  return <svg viewBox="0 0 24 24" width={s} height={s} fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: "none" }}><path d={IC[n]} /></svg>;
}
/** Un vídeo del diseño (SVG propio, fijo: no lleva nada de fuera). */
export function Film({ svg, className, style }: { svg: string; className?: string; style?: CSSProperties }) {
  return <div className={className} style={style} dangerouslySetInnerHTML={{ __html: svg }} />;
}
export const Spin = ({ s = 16 }: { s?: number }) => <Loader2 width={s} height={s} className="rz-spin" aria-hidden="true" style={{ flex: "none" }} />;

const COLORS = ["#1D33FD", "#6A1BFD", "#0E7FC2", "#A21CC4", "#0B7A55", "#B4510B"];
export const initials = (n: string) => n.trim().split(/\s+/).slice(0, 2).map((x) => x[0] || "").join("").toUpperCase() || "?";
/** El icono de Funny: lo que sale en el sitio de quien aún no tiene ni nombre ni foto. */
export const FUNNY_ICON = "/brand/funny-icono-app.webp";
export function FaceImg({ f, size = 40, style, title, blank }: { f: Face; size?: number; style?: CSSProperties; title?: string; /** Lo que sale si no hay foto, en vez de las iniciales. */ blank?: string }) {
  const s: CSSProperties = { width: size, height: size, ...style };
  const src = f.photo || blank || (realName(f.name) ? null : FUNNY_ICON);
  if (src) return <img className="rz-face" src={src} alt="" title={title} style={s} />;
  const h = [...f.name].reduce((a, c) => a + c.charCodeAt(0), 0);
  return <span className="rz-face" title={title} aria-hidden="true" style={{ ...s, background: COLORS[h % COLORS.length], fontSize: Math.round(size * .38) }}>{initials(f.name)}</span>;
}
export function Faces({ list, size = 46, max = 5 }: { list: Face[]; size?: number; max?: number }) {
  return (
    <span style={{ display: "flex" }} role="img" aria-label={list.map((f) => f.name).join(", ")}>
      {list.slice(0, max).map((f, i) => <span key={i} className="rz-ring" style={{ marginLeft: i ? -Math.round(size * .3) : 0 }}><FaceImg f={f} size={size} title={f.name} /></span>)}
      {list.length > max && <span className="rz-ring" style={{ marginLeft: -Math.round(size * .3) }}><span className="rz-face rz-c-blue" style={{ width: size, height: size, fontSize: size * .34, color: "#1D33FD" }}>+{list.length - max}</span></span>}
    </span>
  );
}
/** Quién atiende una reunión, en orden. Lo que llega del calendario del dueño sin más datos es suyo. */
export function hostsOf(m: MeetItem, home: Home | null): MemberInfo[] {
  const all = home?.members || [], l = m.hosts.map((id) => all.find((x) => x.id === id)).filter((x): x is MemberInfo => !!x);
  return m.hosts.length ? l : all.filter((x) => x.is_owner);
}
const WHO_COLORS = 8;
/** El nombre de cada persona del equipo, siempre en su color. */
export function Who({ m, home, max = 2 }: { m: MeetItem; home: Home | null; max?: number }) {
  const l = hostsOf(m, home);
  if (!l.length) return null;
  return (
    <span className="rz-whos">
      {l.slice(0, max).map((x) => <span key={x.id} className={`rz-who rz-p${home!.members.indexOf(x) % WHO_COLORS}`} title={x.is_owner ? "La atiendes tú" : `La atiende ${x.name}`}><FaceImg f={x} size={20} /><b>{x.is_owner ? "Tú" : x.name}</b></span>)}
      {l.length > max && <span className="rz-who rz-c-no"><b>+{l.length - max}</b></span>}
    </span>
  );
}
export const names = (l: string[], and = "y") => (l.length < 2 ? l[0] || "" : `${l.slice(0, -1).join(", ")} ${and} ${l[l.length - 1]}`);

export function Sw({ on, onChange, label, disabled }: { on: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} className={`ag-sw ${on ? "on" : "off"}`} onClick={(e) => { e.stopPropagation(); onChange(!on); }}><i /></button>;
}
export function Stp({ value, set, min, max, step = 1, show, label, w = 76 }: { value: number; set: (v: number) => void; min: number; max: number; step?: number; show?: (v: number) => string; label: string; w?: number }) {
  return (
    <span className="li-stp" role="group" aria-label={label}>
      <button type="button" aria-label={`Menos: ${label}`} disabled={value <= min} onClick={() => set(Math.max(min, value - step))}>−</button>
      <b style={{ minWidth: w }} aria-live="polite">{show ? show(value) : value}</b>
      <button type="button" aria-label={`Más: ${label}`} disabled={value >= max} onClick={() => set(Math.min(max, value + step))}>+</button>
    </span>
  );
}
export function Pill({ on, onClick, children, className = "", style, disabled }: { on: boolean; onClick: () => void; children: ReactNode; className?: string; style?: CSSProperties; disabled?: boolean }) {
  return <button type="button" aria-pressed={on} disabled={disabled} onClick={onClick} className={`rz-pill${on ? " on" : ""} ${className}`} style={style}>{children}</button>;
}

/** Ficha lateral: se cierra con Escape, con la X o pulsando fuera. */
export function Drawer({ label, onClose, children }: { label: string; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLElement>(null), close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const back = document.activeElement as HTMLElement | null;
    box.current?.focus();
    // Con un aviso de confirmación abierto encima, Escape es para el aviso.
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !e.defaultPrevented && !document.querySelector("[role=alertdialog]")) close.current(); };
    document.addEventListener("keydown", key);
    const o = document.body.style.overflow; document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", key); document.body.style.overflow = o; back?.focus?.(); };
  }, []);
  return createPortal(<div className="rz"><div className="rz-veil" onClick={onClose} aria-hidden="true" /><section ref={box} tabIndex={-1} role="dialog" aria-modal="true" aria-label={label} className="rz-drawer" style={{ outline: "none" }}>{children}</section></div>, document.body);
}
export async function copyText(text: string, ok = "Copiado") {
  try { await navigator.clipboard.writeText(text); toast.success(ok); return true; } catch { toast.error("No se ha podido copiar", { description: text }); return false; }
}
export const errText = (e: unknown) => (e as Error)?.message || "Algo ha fallado. Inténtalo otra vez.";

/** Foto cuadrada y pequeña para guardarla con la persona (160 px). */
export async function smallPhoto(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((ok, ko) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ko(new Error("Esa foto no se puede abrir. Prueba con un JPG o PNG.")); i.src = url; });
    const n = Math.min(img.naturalWidth, img.naturalHeight), c = document.createElement("canvas");
    c.width = c.height = 160;
    c.getContext("2d")!.drawImage(img, (img.naturalWidth - n) / 2, (img.naturalHeight - n) / 2, n, n, 0, 0, 160, 160);
    return c.toDataURL("image/jpeg", .86);
  } finally { URL.revokeObjectURL(url); }
}
