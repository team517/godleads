import { useEffect, useState } from "react";
import { Loader2, Mail, MessageSquareReply, XCircle } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { es } from "date-fns/locale";
import { supabase } from "@/integrations/supabase/client";
import { formatPhone } from "@/lib/whatsapp";
import { WhatsAppGlyph } from "./WhatsAppLogo";

type Row = { id: number; kind: string; ok: boolean; new_chat: boolean; text: string | null; error: string | null; created_at: string; lead_id: string | null };
type LeadName = { id: string; first_name: string | null; last_name: string | null; phone: string; company_name: string | null };

const META: Record<string, { icon: React.ComponentType<{ className?: string }>; label: string; cls: string }> = {
  message: { icon: WhatsAppGlyph, label: "WhatsApp enviado a", cls: "bg-green-100 text-green-700 dark:bg-green-500/15 dark:text-green-300" },
  email: { icon: Mail, label: "Correo enviado a", cls: "bg-orange-100 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300" },
  reply: { icon: MessageSquareReply, label: "Respondió", cls: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300" },
};

export function WaActivity({ campaignId, refreshKey }: { campaignId: string; refreshKey: number }) {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [leads, setLeads] = useState<Map<string, LeadName>>(new Map());

  useEffect(() => {
    let alive = true;
    (async () => {
      const { data } = await (supabase as any).from("whatsapp_activity")
        .select("id, kind, ok, new_chat, text, error, created_at, lead_id")
        .eq("campaign_id", campaignId).neq("kind", "check")
        .order("created_at", { ascending: false }).limit(150);
      const list = (data || []) as Row[];
      const ids = [...new Set(list.map((r) => r.lead_id).filter(Boolean))] as string[];
      const map = new Map<string, LeadName>();
      for (let i = 0; i < ids.length; i += 100) {
        const { data: ls } = await (supabase as any).from("whatsapp_leads").select("id, first_name, last_name, phone, company_name").in("id", ids.slice(i, i + 100));
        for (const l of (ls || []) as LeadName[]) map.set(l.id, l);
      }
      if (alive) { setRows(list); setLeads(map); }
    })();
    return () => { alive = false; };
  }, [campaignId, refreshKey]);

  if (rows === null) return <div className="flex justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>;
  if (!rows.length) return (
    <div className="rounded-xl border border-dashed px-6 py-12 text-center text-sm text-muted-foreground">
      Aquí verás cada WhatsApp, correo y respuesta en cuanto la campaña empiece a moverse.
    </div>
  );

  return (
    <ol className="relative space-y-0 rounded-xl border bg-card p-2 sm:p-3">
      {rows.map((r) => {
        const m = META[r.kind] || META.message;
        const Icon = r.ok ? m.icon : XCircle;
        const l = r.lead_id ? leads.get(r.lead_id) : undefined;
        const name = l ? ([l.first_name, l.last_name].filter(Boolean).join(" ") || formatPhone(l.phone)) : "un contacto";
        return (
          <li key={r.id} className="flex gap-3 rounded-lg px-2 py-2.5 hover:bg-muted/40">
            <span className={`mt-0.5 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full ${r.ok ? m.cls : "bg-destructive/10 text-destructive"}`}><Icon className="h-4 w-4" /></span>
            <div className="min-w-0 flex-1">
              <p className="text-sm">
                {r.ok ? (r.kind === "reply"
                  ? <><b className="font-medium">{name}</b> {m.label.toLowerCase()}</>
                  : <>{m.label} <b className="font-medium">{name}</b>{r.new_chat && <span className="ml-1.5 rounded bg-green-100 px-1.5 py-0.5 text-[10px] font-semibold text-green-800 dark:bg-green-500/15 dark:text-green-300">nueva conversación</span>}</>)
                  : <>No se pudo: {m.label.toLowerCase()} <b className="font-medium">{name}</b></>}
                {l?.company_name && <span className="text-muted-foreground"> · {l.company_name}</span>}
              </p>
              {r.text && <p className={`mt-1 line-clamp-3 whitespace-pre-wrap rounded-md px-2.5 py-1.5 text-xs leading-relaxed ${r.kind === "reply" ? "bg-amber-50 text-amber-950 dark:bg-amber-500/10 dark:text-amber-100" : r.kind === "message" ? "bg-[#d9fdd3]/60 text-[#111b21] dark:bg-[#005c4b]/40 dark:text-[#e9edef]" : "bg-muted/60 text-muted-foreground"}`}>{r.text}</p>}
              {!r.ok && r.error && <p className="mt-1 text-xs text-destructive">{r.error}</p>}
            </div>
            <time className="flex-shrink-0 text-[11px] text-muted-foreground" dateTime={r.created_at} title={new Date(r.created_at).toLocaleString("es-ES")}>
              {formatDistanceToNow(new Date(r.created_at), { addSuffix: true, locale: es })}
            </time>
          </li>
        );
      })}
    </ol>
  );
}
