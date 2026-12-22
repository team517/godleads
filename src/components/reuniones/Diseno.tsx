/* Paso «Diseño»: el logo, el nombre, la descripción y el color de la página de cada enlace. */
import { useRef, useState } from "react";
import { COLORS } from "../../../supabase/functions/_shared/booking-look";
import type { BookingLink } from "../../../supabase/functions/_shared/booking-links";
import { smallLogo } from "./marca";
import { errText, Ic, Spin, Sw } from "./ui";

export function Diseno({ l, set }: { l: BookingLink; set: (p: Partial<BookingLink>) => void }) {
  const file = useRef<HTMLInputElement>(null), [busy, setBusy] = useState(false), [err, setErr] = useState(""), [over, setOver] = useState(false);
  const now = useRef(set); now.current = set;   // el logo tarda un momento: no se pisa lo que se escriba mientras
  const put = async (f?: File | null) => {
    if (!f) return;
    setBusy(true); setErr("");
    try { const logo = await smallLogo(f); now.current({ logo }); } catch (e) { setErr(errText(e)); } finally { setBusy(false); }
  };
  const own = !COLORS.some(([c]) => c === l.color), n = (l.description || "").length;
  return (
    <>
      <h2 className="rz-h2">Tu página, con tu marca</h2>
      <div className="rz-lb" style={{ marginTop: 18 }}>Logo</div>
      <div className={`rz-drop${over ? " over" : ""}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={(e) => { e.preventDefault(); setOver(false); void put(e.dataTransfer.files?.[0]); }}>
        {l.logo ? <>
          <span className="rz-logobox"><img src={l.logo} alt="Tu logo" className="rz-logo" style={{ maxHeight: 60, maxWidth: 190 }} /></span>
          <span style={{ display: "flex", gap: 8, flexWrap: "wrap" }}><button type="button" className="ag-ghost" style={{ minHeight: 44 }} disabled={busy} onClick={() => file.current?.click()}>{busy ? <Spin /> : <Ic n="edit" />}Cambiar</button><button type="button" className="ag-ghost rz-danger" style={{ minHeight: 44 }} disabled={busy} onClick={() => set({ logo: null })}><Ic n="trash" />Quitar</button></span>
        </> : <button type="button" className="rz-bare" disabled={busy} onClick={() => file.current?.click()} style={{ display: "flex", alignItems: "center", gap: 14, width: "100%", minHeight: 60 }}>
          <span className="rz-c-vio" style={{ width: 52, height: 52, borderRadius: 16, display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}>{busy ? <Spin s={22} /> : <Ic n="plus" s={22} w={2.4} />}</span>
          <span><b style={{ display: "block", fontSize: 15.5 }}>Sube tu logo</b><span className="rz-mu" style={{ fontSize: 13.5 }}>Arrástralo aquí o elígelo. PNG, JPG o SVG</span></span>
        </button>}
        <input ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml,image/*" hidden aria-label="Logo" onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; void put(f); }} />
      </div>
      {err && <p className="rz-err" role="alert" style={{ marginTop: 8 }}>{err}</p>}

      <label style={{ display: "block", marginTop: 22 }}><span className="rz-lb">Nombre de tu empresa</span><input className="rz-in1" value={l.brand || ""} maxLength={60} placeholder="Déjalo vacío si tu logo ya lo lleva" onChange={(e) => set({ brand: e.target.value })} /></label>
      <label style={{ display: "block", marginTop: 22 }}><span className="rz-lb" style={{ display: "flex", justifyContent: "space-between" }}>Descripción<span className="rz-mu" style={{ fontWeight: 500 }} aria-hidden="true">{n > 450 && `${n} de 600`}</span></span><textarea className="rz-in1" rows={4} maxLength={600} value={l.description || ""} placeholder="Media hora para ver cómo consigues clientes hoy y resolver tus dudas." onChange={(e) => set({ description: e.target.value })} style={{ lineHeight: 1.5, resize: "vertical" }} /></label>

      <div className="rz-lb" id="rz-color" style={{ marginTop: 22 }}>Color</div>
      <div role="group" aria-labelledby="rz-color" style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>
        {COLORS.map(([c, t]) => <button key={c} type="button" className={`rz-swatch${l.color === c ? " on" : ""}`} aria-label={t} title={t} aria-pressed={l.color === c} onClick={() => set({ color: c })}><i style={{ background: c }}>{l.color === c && <Ic n="check" s={17} w={3} />}</i></button>)}
        <label className={`rz-swatch wide${own ? " on" : ""}`}><i style={{ background: own ? l.color : "conic-gradient(#F43F5E,#F59E0B,#22C55E,#06B6D4,#6366F1,#D946EF,#F43F5E)" }} /><span>{own ? l.color : "Otro"}</span><input type="color" aria-label="Elegir otro color" value={l.color} onChange={(e) => set({ color: e.target.value.toUpperCase() })} /></label>
      </div>

      <div className="ag-row" style={{ minHeight: 44, marginTop: 24 }}><span style={{ flex: 1 }}><b style={{ display: "block", fontSize: 15.5, fontWeight: 600 }}>Enseñar la foto de quien atiende</b><span className="rz-mu" style={{ fontSize: 13.5 }}>Sale encima del nombre de la reunión</span></span><Sw on={l.faces} label="Enseñar la foto de quien atiende" onChange={(faces) => set({ faces })} /></div>
    </>
  );
}
