/* Reuniones: la portada antes de tener enlaces, los tipos de reunión y «Tu enlace ya funciona». */
import { useState } from "react";
import type { LinkInfo } from "@/lib/booking-api";
import type { LinkType } from "../../../supabase/functions/_shared/booking-links";
import { FILM, FILM_FILTER, FILM_FOLLOW, FILM_LINK, TY_EQUIPO, TY_GRUPO, TY_RESP, TY_TURNOS, TY_UNO } from "./films";
import type { Icon } from "./icons";
import { copyText, Film, FUNNY, GCAL, Ic, Spin } from "./ui";

const OK = ["Solo se ofrecen las horas que tienes libres", "La invitación os llega a los dos, con el enlace de Meet", "Cada persona ve la hora de su país"];

export function Portada({ ready, busy, onConnect, onCreate }: { ready: boolean; busy: boolean; onConnect: () => void; onCreate: () => void }) {
  return (
    <>
      <div className="rz-card" style={{ marginTop: 20, padding: 14, display: "flex", flexWrap: "wrap", gap: 14, alignItems: "stretch", borderRadius: 28 }}>
        <div style={{ flex: "1 1 300px", minWidth: 0, padding: "22px 12px 18px 16px", display: "flex", flexDirection: "column", justifyContent: "center" }}>
          <h2 style={{ fontSize: "clamp(27px,3vw,34px)", lineHeight: 1.12, fontWeight: 700, letterSpacing: "-.03em" }}>{ready ? "Calendario conectado. Crea tu enlace" : "Conecta tu calendario y listo"}</h2>
          <p className="rz-t2" style={{ marginTop: 12, fontSize: 16.5, lineHeight: 1.5 }}>{ready ? "Elige qué tipo de reunión quieres y compártelo. Lo demás va solo." : "Es lo único que tienes que conectar. Las videollamadas de Google Meet ya vienen incluidas."}</p>
          {ready ? <button type="button" className="ag-btn" onClick={onCreate} style={{ marginTop: 22, alignSelf: "flex-start", fontSize: 16, minHeight: 52, padding: "10px 22px" }}><Ic n="plus" s={18} w={2.4} />Crear mi primer enlace</button>
            : <button type="button" className="ag-btn" disabled={busy} onClick={onConnect} style={{ marginTop: 22, alignSelf: "flex-start", padding: "10px 20px 10px 10px", fontSize: 16, minHeight: 52 }}><span className="rz-gbox" style={{ width: 34, height: 34, color: "#1D33FD" }}>{busy ? <Spin s={20} /> : <img src={GCAL} alt="" width={24} height={24} />}</span>Conectar Google Calendar</button>}
          <div className="rz-t3" style={{ display: "flex", flexDirection: "column", gap: 11, marginTop: 24, fontSize: 15 }}>
            {OK.map((t) => <span key={t} style={{ display: "flex", gap: 10, alignItems: "center" }}><span className="rz-ok" style={{ display: "flex" }}><Ic n="check" s={18} w={2.8} /></span>{t}</span>)}
          </div>
        </div>
        <Film svg={FILM} className="rz-stage" style={{ flex: "1.5 1 min(480px,100%)", minWidth: 0, padding: "10px 14px 12px", display: "grid", alignItems: "center", boxSizing: "border-box" }} />
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(300px,100%),1fr))", gap: 16, marginTop: 16 }}>
        {[[FILM_LINK, "Crea tu enlace", "Para una persona, para un grupo o repartiendo entre tu equipo."], [FILM_FILTER, "Filtra antes de agendar", "Haz tus preguntas y deja pasar solo a quien te interesa."], [FILM_FOLLOW, "Seguimiento automático", "Recordatorios, gracias y otra hora para quien no aparece."]].map(([f, t, s]) => (
          <button key={t} type="button" className="tp-card" onClick={onCreate}><Film svg={f} className="rz-stage" style={{ borderRadius: 0, padding: "4px 8px", width: "100%", boxSizing: "border-box" }} /><div style={{ padding: "16px 18px 18px" }}><b style={{ fontSize: 17 }}>{t}</b><div className="rz-t2" style={{ fontSize: 14.5, marginTop: 5, lineHeight: 1.45 }}>{s}</div></div></button>
        ))}
      </div>
    </>
  );
}

const TYPES: [LinkType, string, string, string, string][] = [
  ["turnos", "Por turnos", "Recomendada", "Primero te llegan a ti. Si estás ocupado, pasan a alguien de tu equipo.", TY_TURNOS],
  ["uno", "Uno a uno", "", "Tú con una persona. El de toda la vida.", TY_UNO],
  ["resp", "Según lo que contesten", "", "La respuesta decide quién de tu equipo atiende.", TY_RESP],
  ["equipo", "Todo el equipo", "", "Solo salen las horas en las que podéis todos.", TY_EQUIPO],
  ["grupo", "En grupo", "", "Una hora con varias plazas: demos, clases o webinars.", TY_GRUPO],
];
export function Tipos({ onBack, onPick, onAi }: { onBack: () => void; onPick: (t: LinkType | null) => void; onAi: (text: string) => Promise<void> }) {
  const [text, setText] = useState(""), [busy, setBusy] = useState(false);
  const go = async () => { if (text.trim().length < 5 || busy) return; setBusy(true); try { await onAi(text.trim()); } finally { setBusy(false); } };
  return (
    <div className="ag-view rz-pad">
      <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
        <button type="button" className="ag-ghost" onClick={onBack} style={{ padding: "8px 12px", minHeight: 44 }}><Ic n="back" />Reuniones</button>
        <div><h1 style={{ fontSize: 26, fontWeight: 700, letterSpacing: "-.02em" }}>¿Qué tipo de reunión quieres?</h1><div className="rz-mu" style={{ fontSize: 15 }}>Luego puedes cambiarlo todo</div></div>
      </div>
      <form className="rz-grad rz-funny" style={{ marginTop: 18 }} onSubmit={(e) => { e.preventDefault(); void go(); }}>
        <div className="rz-in2">
          <img src={FUNNY} alt="" style={{ width: 34, height: 34, borderRadius: 10 }} />
          <input className="rz-bare" aria-label="Describe tu reunión" maxLength={500} value={text} onChange={(e) => setText(e.target.value)} placeholder="Díselo a Funny: «demo de 30 min, que pregunte cuántos son»" style={{ flex: "1 1 220px", fontSize: 15.5, minHeight: 40 }} />
          <button type="submit" className="ag-btn" disabled={busy || text.trim().length < 5} style={{ minHeight: 44 }}>{busy ? <Spin /> : <Ic n="spark" />}{busy ? "Funny lo está montando…" : "Crear con Funny"}</button>
        </div>
      </form>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(min(310px,100%),1fr))", gap: 16, marginTop: 20 }}>
        {TYPES.map(([k, n, tag, d, f]) => (
          <button key={k} type="button" className="tp-card" onClick={() => onPick(k)}>
            <div className="tp-prev" style={{ width: "100%" }}><Film svg={f} style={{ display: "contents" }} /><span className="tp-go">Elegir →</span></div>
            <div style={{ padding: "16px 18px 20px" }}><div style={{ display: "flex", alignItems: "center", gap: 8 }}><b style={{ fontSize: 18 }}>{n}</b>{tag && <span className="ag-chip rz-c-vio">{tag}</span>}</div><div className="rz-t2" style={{ fontSize: 14.5, marginTop: 6, lineHeight: 1.45 }}>{d}</div></div>
          </button>
        ))}
        <button type="button" className="tp-card rz-dash" onClick={() => onPick(null)}>
          <div className="tp-prev" style={{ width: "100%", display: "flex", alignItems: "center", justifyContent: "center" }}><span className="rz-dash rz-vio" style={{ width: 58, height: 58, borderRadius: "50%", display: "flex", alignItems: "center", justifyContent: "center" }}><Ic n="plus" s={26} w={2.4} /></span></div>
          <div style={{ padding: "16px 18px 20px" }}><b style={{ fontSize: 18 }}>Desde cero</b><div className="rz-t2" style={{ fontSize: 14.5, marginTop: 6, lineHeight: 1.45 }}>Empieza en blanco y móntalo a tu manera.</div></div>
        </button>
      </div>
    </div>
  );
}

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;");
export const embedCode = (l: { url: string; title: string }) => `<iframe src="${esc(l.url)}?web=1" title="${esc(l.title)}" style="width:100%;height:860px;border:0;border-radius:20px" loading="lazy"></iframe>`;
export const buttonCode = (l: { url: string }) => `<a href="${esc(l.url)}" style="display:inline-block;background:#1D33FD;color:#ffffff;font-family:Arial,sans-serif;font-size:15px;font-weight:bold;text-decoration:none;border-radius:10px;padding:12px 20px">Reserva una reunión</a>`;
/** Copia el botón como botón (para pegarlo en la firma) y, si no se puede, su código. */
async function copyButton(l: LinkInfo) {
  const html = buttonCode(l);
  try { await navigator.clipboard.write([new ClipboardItem({ "text/html": new Blob([html], { type: "text/html" }), "text/plain": new Blob([l.url], { type: "text/plain" }) })]); const { toast } = await import("sonner"); toast.success("Botón copiado: pégalo en tu firma"); }
  catch { await copyText(html, "Código del botón copiado"); }
}

export function Listo({ l, onBack }: { l: LinkInfo; onBack: () => void }) {
  const show = l.url.replace(/^https?:\/\/(www\.)?/, ""), cut = show.lastIndexOf("/") + 1;
  const S: [string, string, Icon, string, () => void][] = [
    ["En una campaña", "Copia una frase lista para el final de tus correos.", "send", "linear-gradient(135deg,#1D33FD,#6A1BFD)", () => void copyText(`Si te va bien, elige aquí el momento que prefieras: ${l.url}`, "Frase copiada: pégala en tu campaña")],
    ["En tu web", "Pega un trozo de código y sale tu calendario.", "code", "linear-gradient(135deg,#0E7FC2,#1D33FD)", () => void copyText(embedCode(l), "Código copiado: pégalo en tu web")],
    ["En tu firma", "Un botón de «Reserva una reunión» en tus emails.", "mail", "linear-gradient(135deg,#6A1BFD,#C026D3)", () => void copyButton(l)],
  ];
  return (
    <div className="ag-view rz-pad">
      <button type="button" className="ag-ghost" onClick={onBack} style={{ padding: "8px 12px", minHeight: 44 }}><Ic n="back" />Reuniones</button>
      <div className="rz-stage" style={{ marginTop: 16, borderRadius: 28, padding: "44px 20px 40px", color: "#FFFFFF", textAlign: "center" }}>
        <img src="/brand/funny-icono-app.webp" alt="" className="rz-float" style={{ width: 84, height: 84, borderRadius: 24, boxShadow: "0 18px 40px rgba(5,8,40,.4)", margin: "0 auto" }} />
        <h1 style={{ marginTop: 18, fontSize: "clamp(29px,4vw,38px)", fontWeight: 700, letterSpacing: "-.03em", lineHeight: 1.1 }}>Tu enlace ya funciona</h1>
        <p style={{ marginTop: 10, fontSize: 17, color: "#E1E5FF" }}>Compártelo y las reuniones caen solas en tu calendario</p>
        <div className="rz-card" style={{ display: "flex", alignItems: "center", gap: 10, borderRadius: 18, padding: "9px 9px 9px 20px", width: "min(600px,100%)", boxSizing: "border-box", margin: "26px auto 0", textAlign: "left", flexWrap: "wrap" }}><span className="rz-t3" style={{ flex: "1 1 220px", minWidth: 0, fontSize: 17, fontWeight: 600, overflowWrap: "anywhere" }}><span className="rz-mu">{show.slice(0, cut)}</span>{show.slice(cut)}</span><button type="button" className="ag-btn" onClick={() => void copyText(l.url, "Enlace copiado")} style={{ minHeight: 48, boxShadow: "none" }}><Ic n="copy" s={17} />Copiar enlace</button></div>
        <a href={l.url} target="_blank" rel="noreferrer" style={{ display: "inline-flex", alignItems: "center", gap: 8, color: "#FFFFFF", fontSize: 15.5, fontWeight: 700, marginTop: 12, minHeight: 44 }}>Ver cómo lo ve la gente<Ic n="ext" s={15} w={2.2} /></a>
      </div>
      <h2 style={{ marginTop: 26, fontSize: 20, fontWeight: 700, letterSpacing: "-.02em" }}>Ponlo donde te lean</h2>
      <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(240px,100%),1fr))", gap: 14, marginTop: 14 }}>
        {S.map(([t, s, ic, bg, f]) => <button key={t} type="button" className="ag-card" style={{ padding: 20 }} onClick={f}><span className="ag-ic" style={{ background: bg }}><Ic n={ic} s={20} /></span><b style={{ fontSize: 17, marginTop: 14 }}>{t}</b><span className="rz-t2" style={{ fontSize: 14.5, marginTop: 4, lineHeight: 1.45 }}>{s}</span></button>)}
      </div>
    </div>
  );
}
