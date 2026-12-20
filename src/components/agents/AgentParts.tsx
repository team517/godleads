import type { CSSProperties, ReactNode } from "react";
import { useAuth } from "@/contexts/AuthContext";
import { useProfile } from "@/contexts/ProfileContext";
import { useSubscription } from "@/contexts/SubscriptionContext";
import { canUseLinkedIn } from "@/lib/linkedin";
import type { AgentAccess, AgentStatus, BuiltinKey } from "@/lib/agents-view";
import "./agentes.css";

/* Piezas del diseño «Agentes IA» (paginas/Agentes.html, 18-12-2026): iconos de trazo, el cuadrado de
   cada agente, la píldora de estado, el interruptor y el «vídeo» del agente respondiendo. */

/** Trazos de los iconos del diseño (viewBox 24, trazo redondeado). */
export const P = {
  plus: "M12 5v14M5 12h14",
  search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zM20 20l-3.5-3.5",
  types: "M12 3l4 7H8zM7 14a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7zM14 14h7v7h-7z",
  filter: "M3 5h18l-7 8v6l-4 2v-8z",
  chevDown: "M6 9l6 6 6-6",
  chevLeft: "M15 18l-6-6 6-6",
  chevRight: "M9 6l6 6-6 6",
  list: "M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01",
  grid: "M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z",
  dots: "M5 12h.01M12 12h.01M19 12h.01",
  sparkle: "M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z",
  reply: "M9 14L4 9l5-5M4 9h10a6 6 0 0 1 6 6v5",
  follow: "M17 2l4 4-4 4M3 11V9a3 3 0 0 1 3-3h15M7 22l-4-4 4-4M21 13v2a3 3 0 0 1-3 3H3",
  calendar: "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4",
  shield: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6zM9 12l2 2 4-4",
  linkedin: "M16 8a6 6 0 0 1 6 6v7h-4v-7a2 2 0 0 0-4 0v7h-4v-7a6 6 0 0 1 6-6zM2 9h4v12H2zM4 2a2 2 0 1 1 0 4 2 2 0 0 1 0-4z",
  globe: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18",
  inbox: "M22 12h-6l-2 3h-4l-2-3H2M5.5 5h13L22 12v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6z",
  info: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 11v6M12 7.5h.01",
  check: "M5 12l5 5 9-10",
  checkCircle: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8 12l3 3 5-6",
  alert: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8v5M12 16h.01",
  x: "M6 6l12 12M18 6L6 18",
  pause: "M8 5v14M16 5v14",
  play: "M7 4l13 8-13 8z",
  gear: "M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM19 12l2-1-1-3-2 .2-1.3-1.3.2-2-3-1-1 2h-1.8l-1-2-3 1 .2 2L6.9 7.2 5 7 4 10l2 1v2l-2 1 1 3 2-.2 1.3 1.3-.2 2 3 1 1-2h1.8l1 2 3-1-.2-2 1.3-1.3 2 .2 1-3-2-1z",
  bolt: "M13 2L4 14h7l-1 8 9-12h-7z",
  link: "M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1",
  pen: "M4 20h4L19 9l-4-4L4 16zM13.5 6.5l4 4",
  trash: "M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3",
  log: "M8 6h13M8 12h13M8 18h9M3 6h.01M3 12h.01M3 18h.01",
  arrowRight: "M5 12h14M13 6l6 6-6 6",
  smile: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM8.5 14a4 4 0 0 0 7 0M9 9.5h.01M15 9.5h.01",
  neutral: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8zM12 12h.01",
  briefcase: "M4 8h16v12H4zM9 8V5h6v3",
  coffee: "M5 9h11v6a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4zM16 11h1.5a2.5 2.5 0 0 1 0 5H16M8 3v3M12 3v3",
  target: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7a5 5 0 1 0 0 10 5 5 0 0 0 0-10zM12 11a1 1 0 1 0 0 2 1 1 0 0 0 0-2z",
  tag: "M3 12V4h8l10 10-8 8zM7.5 7.5h.01",
  clock: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM12 7v5l3 2",
  mail: "M3 6h18v12H3zM3 7l9 7 9-7",
} as const;

export function Glyph({ d, size = 16, sw = 1.9, className, style }: { d: string; size?: number; sw?: number; className?: string; style?: CSSProperties }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} fill="none" stroke="currentColor" strokeWidth={sw} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={className} style={style}>
      <path d={d} />
    </svg>
  );
}

/** Degradados de cada tipo de agente (los del diseño). */
export const GRAD = {
  reply: "linear-gradient(135deg,#1D33FD,#6A1BFD)",
  find: "linear-gradient(135deg,#03C8F0,#1D33FD)",
  follow: "linear-gradient(135deg,#6A1BFD,#D001FB)",
  meet: "linear-gradient(135deg,#16A34A,#03C8F0)",
  assistant: "linear-gradient(135deg,#6A1BFD,#D001FB)",
  deliver: "linear-gradient(135deg,#03C8F0,#16A34A)",
  linkedin: "linear-gradient(135deg,#0A66C2,#1D33FD)",
  web: "linear-gradient(135deg,#A1A1AA,#71717A)",
  funny: "linear-gradient(135deg,#03E4FF,#1D33FD 45%,#6A1BFD 75%,#D001FB)",
} as const;

export const BUILTIN_ICON: Record<BuiltinKey, string> = {
  funny: P.sparkle, find: P.search, deliver: P.shield, linkedin: P.linkedin, follow: P.follow, meet: P.calendar, web: P.globe,
};

export const FUNNY_ICON = "/brand/funny-icono-app.webp";

/** El cuadrado del agente: degradado + Funny dentro (como en las tarjetas del diseño). */
export function AgentTile({ bg, size = 42, radius = 13, inner = 24, icon }: { bg: string; size?: number; radius?: number; inner?: number; icon?: string }) {
  return (
    <span className="ag-ic" style={{ background: bg, width: size, height: size, borderRadius: radius }}>
      {icon
        ? <Glyph d={icon} size={Math.round(inner * 0.84)} sw={2} />
        : <img src={FUNNY_ICON} alt="" width={inner} height={inner} style={{ width: inner, height: inner, borderRadius: Math.round(inner * 0.29) }} />}
    </span>
  );
}

const STATUS_LOOK: Record<AgentStatus, { label: string; bg: string; fg: string; dot: string }> = {
  active: { label: "Activo", bg: "var(--dk-b-e7f6ee)", fg: "var(--dk-f-0c7a4b)", dot: "#16A34A" },
  paused: { label: "En pausa", bg: "var(--dk-b-fff4e5)", fg: "var(--dk-f-b45309)", dot: "#F59E0B" },
  draft: { label: "Sin etiquetas", bg: "var(--dk-b-f1eeff)", fg: "var(--dk-f-6a1bfd)", dot: "#6A1BFD" },
};

export function StatusChip({ status, label }: { status: AgentStatus; label?: string }) {
  const s = STATUS_LOOK[status];
  return (
    <span className="ag-chip" style={{ background: s.bg, color: s.fg }}>
      <span style={{ width: 7, height: 7, borderRadius: "50%", background: s.dot, display: "block" }} />
      {label || s.label}
    </span>
  );
}

export function Chip({ children, bg = "var(--dk-b-f1eeff)", fg = "var(--dk-f-6a1bfd)", style }: { children: ReactNode; bg?: string; fg?: string; style?: CSSProperties }) {
  return <span className="ag-chip" style={{ background: bg, color: fg, ...style }}>{children}</span>;
}

export function Switch({ on, onChange, label, disabled }: { on: boolean; onChange: () => void; label: string; disabled?: boolean }) {
  return (
    <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled} className={`ag-sw ${on ? "on" : "off"}`} onClick={onChange}>
      <i />
    </button>
  );
}

export function InfoTip({ text }: { text: string }) {
  return <span title={text} aria-label={text} style={{ color: "var(--dk-f-a1a1aa)", display: "flex", cursor: "help" }}><Glyph d={P.info} size={14} /></span>;
}

/** El «vídeo» del diseño: un lead pregunta, Funny escribe, responde y queda la reunión agendada.
 *  Es una ilustración de cómo trabaja el agente (no datos de la cuenta). */
export function ReplyDemo({ label = "Agente de respuestas · así trabaja", reply = "Te paso los precios por aquí y, si te encaja, lo vemos el jueves a las 10. ¿Te va bien?" }: { label?: string; reply?: string }) {
  return (
    <div className="ag-vid" aria-label="Animación: así responde el agente a un lead" role="img">
      <div style={{ position: "absolute", left: 16, top: 14, display: "flex", alignItems: "center", gap: 8, color: "var(--dk-f-ffffff)", fontSize: 12.5, fontWeight: 700, background: "var(--dk-b-0b0b1e59)", borderRadius: 999, padding: "5px 12px 5px 6px", zIndex: 2 }}>
        <img src={FUNNY_ICON} alt="" style={{ width: 20, height: 20, borderRadius: 6 }} />{label}
      </div>
      <div style={{ position: "relative", padding: "52px 18px 30px", display: "flex", flexDirection: "column", gap: 10 }}>
        <div className="av av1" style={{ alignSelf: "flex-start", maxWidth: "82%", background: "var(--dk-b-ffffff)", color: "var(--dk-f-18181b)", borderRadius: "4px 16px 16px 16px", padding: "11px 13px", boxShadow: "0 10px 24px var(--dk-s-05082840)" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5 }}>
            <img src="/brand/personas/alvaro.webp" alt="" style={{ width: 22, height: 22, borderRadius: "50%", objectFit: "cover" }} />
            <b>Álvaro M.</b><span style={{ color: "var(--dk-f-71717a)" }}>· Kubbo</span>
          </div>
          <div style={{ fontSize: 13.5, marginTop: 6, lineHeight: 1.4 }}>¿Cuánto cuesta y cuándo podríamos verlo?</div>
        </div>
        <div className="av av2" style={{ display: "flex", alignItems: "center", gap: 8, background: "var(--dk-b-ffffff)", borderRadius: 14, padding: "9px 12px", position: "absolute", right: 18, top: 112 }}>
          <img src={FUNNY_ICON} alt="" style={{ width: 20, height: 20, borderRadius: 6 }} />
          <span className="av-dots"><i /><i /><i /></span>
          <span style={{ fontSize: 12, color: "var(--dk-f-52525b)" }}>Funny está escribiendo…</span>
        </div>
        <div className="av av3" style={{ alignSelf: "flex-end", maxWidth: "84%", background: "var(--dk-b-1d33fd)", color: "var(--dk-f-ffffff)", borderRadius: "16px 16px 4px 16px", padding: "11px 13px", fontSize: 13.5, lineHeight: 1.4, position: "relative" }}>
          {reply}
          <span className="av av4" style={{ position: "absolute", right: -8, bottom: -8, width: 22, height: 22, borderRadius: "50%", background: "var(--dk-b-22c55e)", border: "2px solid var(--dk-l-ffffff)", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <Glyph d={P.check} size={12} sw={3} />
          </span>
        </div>
        <div className="av av5" style={{ alignSelf: "flex-start", display: "flex", alignItems: "center", gap: 10, background: "var(--dk-b-ffffff)", color: "var(--dk-f-18181b)", borderRadius: 14, padding: "9px 12px", boxShadow: "0 10px 24px var(--dk-s-05082840)" }}>
          <img src="/brand/calendly.svg" alt="" style={{ width: 24, height: 24 }} />
          <span><b style={{ display: "block", fontSize: 13 }}>Reunión agendada</b><span style={{ fontSize: 11.5, color: "var(--dk-f-71717a)" }}>Jueves 10:00 · Google Meet</span></span>
        </div>
      </div>
      <div className="av-bar" style={{ position: "absolute", left: 16, right: 16, bottom: 12 }}><i /></div>
    </div>
  );
}

/** A qué agentes de Funnyleads llega la cuenta (las mismas reglas que el menú lateral). */
export function useAgentAccess(): AgentAccess {
  const { user } = useAuth();
  const { profile } = useProfile();
  const { isAdmin, tier } = useSubscription();
  const email = (user?.email || "").toLowerCase();
  const routes = profile.allowed_routes;
  const allowed = (p: string) => !routes || routes.some((r) => p === r || p.startsWith(`${r}/`));
  return {
    canLeads: allowed("/leads"),
    canFind: isAdmin || !!profile.lead_finder_enabled,
    canDeliver: allowed("/deliverability"),
    canLinkedIn: allowed("/linkedin") && canUseLinkedIn(email, tier),
    canFollow: allowed("/seguimiento"),
    canMeet: allowed("/settings") && !profile.client_login_of,
  };
}
