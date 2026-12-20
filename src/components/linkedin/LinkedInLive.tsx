// LinkedIn (18-12-2026): la tarjeta «Campaña LinkedIn · en directo» del diseño. Enseña lo último que
// han hecho de verdad tus campañas (visitas, invitaciones, aceptadas, mensajes, respuestas) con la
// animación del diseño; si aún no hay actividad, enseña cómo funciona (sin nombres inventados).
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Ico, LiImg } from "./design";
import { ACT_META, leadName, type LeadName } from "./LinkedInActivity";

export interface LiveEvent { kind: string; title: string; sub: string }

const HOW: LiveEvent[] = [
  { kind: "visit", title: "Perfil visitado", sub: "Funny visita su perfil primero" },
  { kind: "invite", title: "Invitación enviada", sub: "Con tu nota personalizada" },
  { kind: "accepted", title: "Invitación aceptada", sub: "Ahora sois contactos de 1.er grado" },
  { kind: "message", title: "Mensaje enviado", sub: "Y el seguimiento, a los días que elijas" },
  { kind: "reply", title: "¡Ha respondido!", sub: "La secuencia se para y te llega a Unibox" },
];

export function LinkedInLive({ events: given }: { events?: LiveEvent[] | null }) {
  const [loaded, setLoaded] = useState<LiveEvent[] | null>(null);
  useEffect(() => {
    if (given !== undefined) return;
    let alive = true;
    (async () => {
      const { data } = await (supabase as any).from("linkedin_activity").select("kind, text, lead_id, created_at")
        .eq("ok", true).in("kind", ["visit", "invite", "accepted", "message", "reply", "email", "follow"])
        .order("created_at", { ascending: false }).limit(5);
      const rows = ((data || []) as { kind: string; text: string | null; lead_id: string | null }[]).reverse();
      const ids = [...new Set(rows.map((r) => r.lead_id).filter(Boolean))] as string[];
      const map = new Map<string, LeadName>();
      if (ids.length) {
        const { data: ls } = await (supabase as any).from("linkedin_leads").select("id, first_name, last_name, public_identifier, linkedin_url, company_name, title").in("id", ids);
        for (const l of (ls || []) as LeadName[]) map.set(l.id, l);
      }
      if (!alive) return;
      setLoaded(rows.map((r) => {
        const l = r.lead_id ? map.get(r.lead_id) : undefined;
        const who = l ? `${l.first_name || leadName(l)}${l.last_name ? ` ${l.last_name[0]}.` : ""}${l.title || l.company_name ? ` · ${[l.title, l.company_name].filter(Boolean).join(" en ")}` : ""}` : "";
        const quote = (r.kind === "invite" || r.kind === "reply" || r.kind === "message") && r.text ? `“${r.text.replace(/\s+/g, " ").slice(0, 60)}${r.text.length > 60 ? "…" : ""}”` : "";
        return { kind: r.kind, title: ACT_META[r.kind]?.done || "Actividad", sub: quote || who };
      }));
    })().catch(() => { if (alive) setLoaded([]); });
    return () => { alive = false; };
  }, [given]);

  const real = given !== undefined ? given : loaded;
  const live = !!real && real.length > 0;
  const items = live ? real! : HOW;

  return (
    <div className="lkd-vid" style={{ minHeight: "100%", height: "100%", boxSizing: "border-box" }}>
      <div style={{ position: "absolute", left: 16, top: 14, display: "flex", alignItems: "center", gap: 8, color: "var(--dk-f-ffffff)", fontSize: 12.5, fontWeight: 700, background: "var(--dk-b-0b0b1e59)", borderRadius: 999, padding: "5px 12px 5px 6px", zIndex: 2 }}>
        <LiImg size={20} radius={5} />{live ? "Campaña LinkedIn · en directo" : "Así trabaja una campaña de LinkedIn"}
      </div>
      {real !== null && (
        <div style={{ position: "relative", padding: "50px 18px 28px", display: "flex", flexDirection: "column", gap: 7 }} aria-live="off">
          {items.slice(0, 5).map((e, i) => {
            const m = ACT_META[e.kind] || ACT_META.visit;
            return (
              <div key={i} className={`lkd-lv lkd-lv${i + 1}`} style={{ display: "flex", alignItems: "center", gap: 10, background: "var(--dk-b-ffffff)", borderRadius: 12, padding: "7px 10px", boxShadow: "0 8px 20px var(--dk-s-05082838)" }}>
                <span style={{ width: 28, height: 28, borderRadius: 8, background: m.bg, color: "var(--dk-f-ffffff)", display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}><Ico d={m.d} size={15} /></span>
                <span style={{ minWidth: 0 }}>
                  <b style={{ display: "block", fontSize: 13 }}>{e.title}</b>
                  {e.sub && <span style={{ display: "block", fontSize: 11.5, color: "var(--dk-f-71717a)", whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }}>{e.sub}</span>}
                </span>
              </div>
            );
          })}
        </div>
      )}
      <div className="lkd-bar" style={{ position: "absolute", left: 16, right: 16, bottom: 12 }}><i /></div>
    </div>
  );
}
