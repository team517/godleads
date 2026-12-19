import { useState } from "react";
import { Loader2 } from "lucide-react";
import { toast } from "sonner";
import { gcalCall, GoogleCalendarLogo, GoogleG, type GcalStatus } from "@/components/settings/GoogleCalendarCard";
import { D, Ic } from "@/components/seguimiento/SegUi";

/** Adónde volver tras iniciar sesión con Google (Google devuelve a Configuración › Conexiones). */
export const GCAL_BACK_KEY = "gcal-back";

/* Seguimiento pide Google Calendar: Reuniones y Embudo salen de tus reuniones, y Funny escribe
   a quien no ha aceptado la invitación y recuerda la cita a quien sí. Sin él, esta pantalla. */
export function SegConnectCalendar({ status }: { status: GcalStatus }) {
  const [busy, setBusy] = useState(false);
  const connect = async () => {
    setBusy(true);
    try {
      try { localStorage.setItem(GCAL_BACK_KEY, "/seguimiento"); } catch { /* nada */ }
      const { url } = await gcalCall<{ url: string }>({ action: "connect_url" });
      window.location.assign(url);
    } catch (e: any) { toast.error(e?.message || "No se ha podido abrir Google. Inténtalo otra vez."); setBusy(false); }
  };
  const puntos = [
    { d: D.cal, t: "Tus reuniones, con quién y cuándo, sin apuntar nada a mano" },
    { d: D.mail, t: "Funny escribe a quien no ha aceptado la invitación y recuerda la cita a quien sí" },
    { d: D.send, t: "Follow-ups programados en un calendario, desde tu propio buzón" },
  ];
  return (
    <div className="seg-root">
      <div className="seg-pad" style={{ display: "flex", justifyContent: "center", padding: "56px 20px" }}>
        <div style={{ width: "100%", maxWidth: 560, background: "#FFFFFF", border: "1px solid #ECEBF3", borderRadius: 24, boxShadow: "0 24px 60px rgba(29,51,253,.10)", padding: "34px 30px", textAlign: "center" }}>
          <span style={{ width: 56, height: 56, borderRadius: 16, background: "linear-gradient(135deg, #1D33FD, #6A1BFD)", color: "#FFFFFF", display: "inline-flex", alignItems: "center", justifyContent: "center", boxShadow: "0 10px 22px rgba(29,51,253,.28)" }}><Ic d={D.cal} size={28} /></span>
          <h1 style={{ margin: "18px 0 0", fontSize: 26, fontWeight: 700, letterSpacing: "-.02em", color: "#18181B" }}>Conecta tu Google Calendar</h1>
          <p style={{ margin: "8px auto 0", maxWidth: 440, fontSize: 15, lineHeight: 1.55, color: "#52525B" }}>
            Seguimiento trabaja con tus reuniones. Conéctalo una vez y lo tienes todo aquí: reuniones, embudo y follow-ups.
          </p>
          <ul style={{ listStyle: "none", margin: "22px 0 0", padding: 0, display: "flex", flexDirection: "column", gap: 10, textAlign: "left" }}>
            {puntos.map((p) => (
              <li key={p.t} style={{ display: "flex", alignItems: "center", gap: 12, fontSize: 14.5, color: "#27272A", background: "#F7F7FB", borderRadius: 14, padding: "11px 14px" }}>
                <span style={{ width: 30, height: 30, borderRadius: 9, background: "#FFFFFF", color: "#1D33FD", display: "flex", alignItems: "center", justifyContent: "center", flex: "none", boxShadow: "0 2px 6px rgba(11,11,30,.06)" }}><Ic d={p.d} size={15} /></span>
                {p.t}
              </li>
            ))}
          </ul>
          <div style={{ marginTop: 24, display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
            {status.oauth_ready === false ? (
              <p style={{ margin: 0, fontSize: 14, color: "#52525B", background: "#F4F4F5", borderRadius: 12, padding: "10px 14px" }}>Muy pronto podrás conectar tu Google Calendar desde aquí.</p>
            ) : (
              <button type="button" onClick={connect} disabled={busy}
                style={{ display: "inline-flex", alignItems: "center", gap: 12, height: 46, borderRadius: 999, border: "1px solid #DADCE0", background: "#FFFFFF", padding: "0 22px", font: "inherit", fontSize: 15, fontWeight: 600, color: "#1F1F1F", boxShadow: "0 2px 8px rgba(11,11,30,.08)", cursor: busy ? "default" : "pointer", opacity: busy ? 0.7 : 1 }}>
                {busy ? <Loader2 className="h-[18px] w-[18px] animate-spin" /> : <GoogleG />}
                Iniciar sesión con Google
              </button>
            )}
            <span style={{ display: "inline-flex", alignItems: "center", gap: 8, fontSize: 12.5, color: "#71717A" }}>
              <GoogleCalendarLogo height={18} /> Solo pedimos permiso para tu calendario, no para tu correo.
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}
