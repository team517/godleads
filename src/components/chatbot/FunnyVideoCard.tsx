import { useState } from "react";
import { Ico, ICO } from "@/components/chatbot/chat-ui";

/* «Conoce el nuevo Funnyleads»: el vídeo animado del Inicio del chat (tres escenas de 4 s con sus
   barras de progreso, sólo CSS, calcado del diseño). Al pulsarlo se reproduce el vídeo demo real de
   la web pública en el mismo hueco. Las personas y empresas de las escenas son de ejemplo. */

const VIDEO_SRC = "/landing/web/assets/video/demo-funny-en.mp4";
const VIDEO_POSTER = "/landing/web/assets/video/demo-funny-en-poster.jpg";
const P = "/brand/personas";

const fila = { display: "flex", alignItems: "center", gap: 10, background: "rgba(255,255,255,.92)", borderRadius: 12, padding: "7px 10px", color: "#0B0B1E" } as const;
const check = (s: number) => ({ width: s, height: s, borderRadius: "50%", background: "#22C55E", color: "#FFFFFF", fontSize: s === 22 ? 12 : 11, fontWeight: 800, display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }) as const;

function Persona({ foto, nombre, cargo, cls }: { foto: string; nombre: string; cargo: string; cls: string }) {
  return (
    <div className={`flc-r ${cls}`} style={fila}>
      <img src={`${P}/${foto}.webp`} alt="" style={{ width: 28, height: 28, borderRadius: "50%", objectFit: "cover" }} />
      <span style={{ flex: 1 }}><b style={{ display: "block", fontSize: 12.5 }}>{nombre}</b><span style={{ fontSize: 11, color: "var(--dk-f-52525b)" }}>{cargo}</span></span>
      <span style={check(20)}>✓</span>
    </div>
  );
}

export function FunnyVideoCard({ en = false }: { en?: boolean }) {
  const t = (es: string, ing: string) => (en ? ing : es);
  const [play, setPlay] = useState(false);

  if (play) {
    return (
      <div className="flc-vid" style={{ cursor: "default" }}>
        <video src={VIDEO_SRC} poster={VIDEO_POSTER} controls autoPlay playsInline aria-label={t("Vídeo: conoce el nuevo Funnyleads", "Video: meet the new Funnyleads")} />
      </div>
    );
  }

  return (
    <button type="button" className="flc-vid" onClick={() => setPlay(true)}
      aria-label={t("Ver el vídeo: Funnyleads busca leads, Funny responde y agenda la reunión", "Watch the video: Funnyleads finds leads, Funny replies and books the meeting")}>
      {/* Escena 1: funciona en cualquier dispositivo */}
      <div className="flc-sc flc-sc1" aria-hidden="true">
        <div className="flc-glass" style={{ position: "absolute", left: 16, top: 18, width: 128, padding: 6, boxSizing: "border-box", color: "var(--dk-f-0b0b1e)" }}>
          <div className="flc-dev" />
          <div style={{ position: "relative", color: "var(--dk-f-0b0b1e)" }}>
            {[[t("Escritorio", "Desktop"), "M3 4h18v12H3zM8 20h8M12 16v4"], ["Tablet", "M6 3h12v18H6zM11 18h2"], [t("Móvil", "Mobile"), "M8 2h8v20H8zM11 18h2"]].map(([nombre, d], i) => (
              <div key={nombre} style={{ position: "relative", display: "flex", alignItems: "center", gap: 8, height: 30, padding: "0 12px", marginTop: i ? 4 : 0, fontSize: 13, fontWeight: 600 }}>
                <Ico d={d} size={15} />{nombre}
              </div>
            ))}
          </div>
        </div>
        <div className="flc-glass" style={{ position: "absolute", left: 156, top: 18, right: -40, bottom: -20, padding: 0, overflow: "hidden" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 12px", borderBottom: "1px solid var(--dk-l-ffffff66)", fontSize: 13, fontWeight: 700 }}>
            <img src="/brand/funny-app-icon.webp" alt="" style={{ width: 20, height: 20, borderRadius: 6 }} />{t("Agentes", "Agents")}
          </div>
          <div style={{ display: "flex" }}>
            <div style={{ width: 30, display: "flex", flexDirection: "column", alignItems: "center", gap: 10, paddingTop: 10, opacity: 0.8 }}>
              {[ICO.spark, "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-3.5-3.5", "M4 12l16-8-6 16-2-7z", "M5 8h14v12H5zM12 8V4M9 13h.01M15 13h.01", "M3 6h18v12H3zM3 7l9 6 9-6"].map((d) => <Ico key={d} d={d} size={12} />)}
            </div>
            <div style={{ flex: 1, padding: "10px 10px 0 4px", display: "flex", flexDirection: "column", gap: 8 }}>
              <div className="flc-r flc-r1a" style={{ display: "flex", alignItems: "center", gap: 8, background: "var(--dk-b-ffffffd9)", borderRadius: 10, padding: 8, color: "var(--dk-f-0b0b1e)" }}>
                <span style={{ width: 26, height: 26, borderRadius: 8, background: "var(--dk-b-22c55e)", color: "var(--dk-f-ffffff)", display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}><Ico d="M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z" size={14} /></span>
                <span><b style={{ display: "block", fontSize: 12 }}>{t("Agente de entregabilidad", "Deliverability agent")}</b><span style={{ fontSize: 10.5, color: "var(--dk-f-52525b)", whiteSpace: "nowrap" }}>{t("Tus emails, en bandeja de entrada", "Your emails, in the inbox")}</span></span>
              </div>
              <div className="flc-r flc-r1b" style={{ display: "flex", alignItems: "center", gap: 8, background: "var(--dk-b-ffffffd9)", borderRadius: 10, padding: 8, color: "var(--dk-f-0b0b1e)" }}>
                <span style={{ width: 26, height: 26, borderRadius: 8, background: "var(--dk-b-1d33fd)", color: "var(--dk-f-ffffff)", display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}><Ico d="M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-3.5-3.5" size={14} /></span>
                <span><b style={{ display: "block", fontSize: 12 }}>{t("Agente buscador", "Lead finder agent")}</b><span style={{ fontSize: 10.5, color: "var(--dk-f-52525b)", whiteSpace: "nowrap" }}>{t("Prospectos con intención de compra", "Prospects with buying intent")}</span></span>
              </div>
            </div>
          </div>
        </div>
        <span className="flc-cap">{t("Funciona en cualquier dispositivo", "Works on any device")}</span>
      </div>

      {/* Escena 2: busca leads verificados */}
      <div className="flc-sc flc-sc2" aria-hidden="true">
        <div style={{ position: "absolute", left: 18, right: 18, top: 18, display: "flex", alignItems: "center", gap: 8, background: "var(--dk-b-ffffff)", borderRadius: 12, padding: "9px 12px", fontSize: 13, color: "var(--dk-f-0b0b1e)", boxShadow: "0 8px 20px var(--dk-s-0b0b1e26)" }}>
          <span style={{ color: "var(--dk-f-1d33fd)", display: "flex" }}><Ico d={ICO.spark} size={15} /></span>
          <span className="flc-type2">{t("CEOs de SaaS en Madrid", "SaaS CEOs in London")}</span>
          <span style={{ marginLeft: "auto", background: "var(--dk-b-1d33fd)", color: "var(--dk-f-ffffff)", borderRadius: 8, padding: "4px 9px", fontSize: 11.5, fontWeight: 700 }}>{t("Buscar", "Search")}</span>
        </div>
        <div style={{ position: "absolute", left: 18, right: 18, top: 72, display: "flex", flexDirection: "column", gap: 8 }}>
          <Persona foto="alvaro" nombre="Álvaro M." cargo="CEO · Kubbo" cls="flc-r2a" />
          <Persona foto="sara" nombre="Sara P." cargo="CEO · Lumbra" cls="flc-r2b" />
          <Persona foto="marta" nombre="Marta R." cargo="CEO · Quadrant" cls="flc-r2c" />
        </div>
        <span className="flc-cap">{t("Busca leads verificados", "Find verified leads")}</span>
      </div>

      {/* Escena 3: Funny responde y agenda */}
      <div className="flc-sc flc-sc3" aria-hidden="true">
        <div className="flc-r flc-r3a" style={{ position: "absolute", left: 18, right: 40, top: 22, background: "var(--dk-b-ffffff)", borderRadius: "4px 16px 16px 16px", padding: "12px 14px", color: "var(--dk-f-0b0b1e)", boxShadow: "0 10px 24px var(--dk-s-0b0b1e2e)" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <img src={`${P}/alvaro.webp`} alt="" style={{ width: 26, height: 26, borderRadius: "50%", objectFit: "cover" }} />
            <b style={{ fontSize: 12.5 }}>Álvaro M.</b>
            <span style={{ marginLeft: "auto", background: "var(--dk-b-e7f6ee)", color: "var(--dk-f-0c7a4b)", borderRadius: 999, padding: "2px 8px", fontSize: 11, fontWeight: 800 }}>{t("✓ Interesado", "✓ Interested")}</span>
          </div>
          <div style={{ fontSize: 13, marginTop: 8, lineHeight: 1.4 }}>{t("¡Me encaja! ¿Hablamos el jueves a las 10?", "Sounds good! Shall we talk on Thursday at 10?")}</div>
        </div>
        <div className="flc-r flc-r3b" style={{ position: "absolute", left: 70, right: 18, top: 128, display: "flex", alignItems: "center", gap: 10, background: "var(--dk-b-ffffff)", borderRadius: 14, padding: "10px 12px", color: "var(--dk-f-0b0b1e)", boxShadow: "0 10px 24px var(--dk-s-0b0b1e2e)" }}>
          <img src="/brand/calendly.svg" alt="" style={{ width: 30, height: 30 }} />
          <span style={{ flex: 1 }}><b style={{ display: "block", fontSize: 13 }}>{t("Reunión agendada", "Meeting booked")}</b><span style={{ fontSize: 11.5, color: "var(--dk-f-52525b)" }}>{t("Jueves 10:00 · Google Meet", "Thursday 10:00 · Google Meet")}</span></span>
          <span style={check(22)}>✓</span>
        </div>
        <span className="flc-cap">{t("Funny responde y agenda", "Funny replies and books")}</span>
      </div>

      <div className="flc-bars" aria-hidden="true">
        <span className="flc-bar"><i className="flc-b1" /></span>
        <span className="flc-bar"><i className="flc-b2" /></span>
        <span className="flc-bar"><i className="flc-b3" /></span>
      </div>
      <span className="flc-play" aria-hidden="true"><Ico d={ICO.play} size={15} width={2} /></span>
    </button>
  );
}
