import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { es } from "date-fns/locale";
import { supabase } from "@/integrations/supabase/client";
import { Ico, IC } from "./design";

type Row = { id: number; kind: string; ok: boolean; text: string | null; error: string | null; created_at: string; lead_id: string | null };
export type LeadName = { id: string; first_name: string | null; last_name: string | null; public_identifier: string; linkedin_url: string; company_name: string | null; title?: string | null };

/** Cada tipo de actividad: icono y color del diseño (los del vídeo «en directo»). */
export const ACT_META: Record<string, { d: string; bg: string; label: string; done: string }> = {
  visit: { d: IC.eye, bg: "#0A66C2", label: "Visitó el perfil de", done: "Perfil visitado" },
  invite: { d: IC.invite, bg: "#1D33FD", label: "Invitación enviada a", done: "Invitación enviada" },
  accepted: { d: IC.check, bg: "#16A34A", label: "Aceptó la invitación", done: "Invitación aceptada" },
  message: { d: IC.msg, bg: "#6A1BFD", label: "Mensaje enviado a", done: "Mensaje enviado" },
  reply: { d: IC.reply, bg: "#D001FB", label: "Respondió", done: "¡Ha respondido!" },
  withdraw: { d: IC.flag, bg: "#71717A", label: "Invitación retirada (no aceptó) a", done: "Invitación retirada" },
  email: { d: IC.mail, bg: "#F59E0B", label: "Email enviado a", done: "Email enviado" },
  whatsapp: { d: IC.msg, bg: "#16A34A", label: "WhatsApp enviado a", done: "WhatsApp enviado" },
  follow: { d: IC.follow, bg: "#C026D3", label: "Ahora sigue a", done: "Perfil seguido" },
};

export const leadName = (l?: LeadName) => (l ? ([l.first_name, l.last_name].filter(Boolean).join(" ") || l.public_identifier) : "un lead");

export function LinkedInActivity({ campaignId, refreshKey }: { campaignId: string; refreshKey: number }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [leads, setLeads] = useState<Map<string, LeadName>>(new Map());

  useEffect(() => {
    let alive = true;
    (async () => {
      const { data } = await (supabase as any).from("linkedin_activity")
        .select("id, kind, ok, text, error, created_at, lead_id")
        .eq("campaign_id", campaignId).neq("kind", "check")
        .order("created_at", { ascending: false }).limit(150);
      const list = (data || []) as Row[];
      const ids = [...new Set(list.map((r) => r.lead_id).filter(Boolean))] as string[];
      const map = new Map<string, LeadName>();
      for (let i = 0; i < ids.length; i += 100) {
        const { data: ls } = await (supabase as any).from("linkedin_leads")
          .select("id, first_name, last_name, public_identifier, linkedin_url, company_name").in("id", ids.slice(i, i + 100));
        for (const l of (ls || []) as LeadName[]) map.set(l.id, l);
      }
      if (alive) { setRows(list); setLeads(map); }
    })();
    return () => { alive = false; };
  }, [campaignId, refreshKey]);

  if (rows === null) return <div style={{ display: "flex", justifyContent: "center", padding: 40 }}><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>;
  if (!rows.length) return (
    <div style={{ padding: "28px 18px", textAlign: "center", fontSize: 14, color: "#71717A" }}>
      Aquí verás cada visita, invitación, mensaje y respuesta en cuanto la campaña empiece a moverse.
    </div>
  );

  return (
    <ol style={{ listStyle: "none", margin: 0, padding: "0 18px", maxHeight: 520, overflow: "auto" }}>
      {rows.map((r) => {
        const m = ACT_META[r.kind] || ACT_META.visit;
        const l = r.lead_id ? leads.get(r.lead_id) : undefined;
        const name = leadName(l);
        const who = l ? <a href={l.linkedin_url} target="_blank" rel="noopener noreferrer" style={{ color: "#18181B", fontWeight: 700 }}>{name}</a> : <b>{name}</b>;
        return (
          <li key={r.id} style={{ display: "flex", alignItems: "flex-start", gap: 10, padding: "12px 0", borderBottom: "1px solid #F0F0F5", fontSize: 14 }}>
            <span style={{ width: 28, height: 28, borderRadius: 8, background: r.ok ? m.bg : "#DC2626", color: "#FFFFFF", display: "flex", alignItems: "center", justifyContent: "center", flex: "none" }}>
              <Ico d={r.ok ? m.d : IC.close} size={15} />
            </span>
            <div style={{ minWidth: 0, flex: 1 }}>
              <p style={{ margin: 0, lineHeight: 1.45 }}>
                {r.ok ? (r.kind === "accepted" || r.kind === "reply" ? <>{who} {m.label.toLowerCase()}</> : <>{m.label} {who}</>)
                  : <>No se pudo: {m.label.toLowerCase()} <b>{name}</b></>}
                {l?.company_name && <span style={{ color: "#71717A" }}> · {l.company_name}</span>}
              </p>
              {r.text && <p style={{ margin: "6px 0 0", whiteSpace: "pre-wrap", borderRadius: 10, padding: "7px 10px", fontSize: 12.5, lineHeight: 1.5, background: r.kind === "reply" ? "#FBE5FF" : "#F7F7FB", color: r.kind === "reply" ? "#86198F" : "#52525B", display: "-webkit-box", WebkitLineClamp: 3, WebkitBoxOrient: "vertical", overflow: "hidden" }}>{r.text}</p>}
              {!r.ok && r.error && <p style={{ margin: "4px 0 0", fontSize: 12.5, color: "#DC2626" }}>{r.error}</p>}
            </div>
            <time style={{ flex: "none", fontSize: 12, color: "#71717A" }} dateTime={r.created_at} title={new Date(r.created_at).toLocaleString("es-ES")}>
              {formatDistanceToNow(new Date(r.created_at), { addSuffix: true, locale: es })}
            </time>
          </li>
        );
      })}
    </ol>
  );
}
