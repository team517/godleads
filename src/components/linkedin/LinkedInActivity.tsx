import { useEffect, useState } from "react";
import { Eye, Loader2, Mail, MessageSquare, MessageSquareReply, Rss, UserCheck, UserPlus, UserX, XCircle } from "lucide-react";
import { formatDistanceToNow } from "date-fns";
import { es } from "date-fns/locale";
import { supabase } from "@/integrations/supabase/client";
import { WhatsAppGlyph } from "@/components/whatsapp/WhatsAppLogo";

type Row = { id: number; kind: string; ok: boolean; text: string | null; error: string | null; created_at: string; lead_id: string | null };
type LeadName = { id: string; first_name: string | null; last_name: string | null; public_identifier: string; linkedin_url: string; company_name: string | null };

const META: Record<string, { icon: typeof Eye; label: string; cls: string }> = {
  visit: { icon: Eye, label: "Visitó el perfil de", cls: "bg-sky-100 text-sky-700 dark:bg-sky-500/15 dark:text-sky-300" },
  invite: { icon: UserPlus, label: "Invitación enviada a", cls: "bg-violet-100 text-violet-700 dark:bg-violet-500/15 dark:text-violet-300" },
  accepted: { icon: UserCheck, label: "Aceptó la invitación", cls: "bg-indigo-100 text-indigo-700 dark:bg-indigo-500/15 dark:text-indigo-300" },
  message: { icon: MessageSquare, label: "Mensaje enviado a", cls: "bg-emerald-100 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300" },
  reply: { icon: MessageSquareReply, label: "Respondió", cls: "bg-amber-100 text-amber-800 dark:bg-amber-500/15 dark:text-amber-300" },
  withdraw: { icon: UserX, label: "Invitación retirada (no aceptó) a", cls: "bg-muted text-muted-foreground" },
  email: { icon: Mail, label: "Correo enviado a", cls: "bg-orange-100 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300" },
  whatsapp: { icon: WhatsAppGlyph as unknown as typeof Eye, label: "WhatsApp enviado a", cls: "bg-green-100 text-green-700 dark:bg-green-500/15 dark:text-green-300" },
  follow: { icon: Rss, label: "Ahora sigue a", cls: "bg-rose-100 text-rose-700 dark:bg-rose-500/15 dark:text-rose-300" },
};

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

  if (rows === null) return <div className="flex justify-center py-12"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>;
  if (!rows.length) return (
    <div className="rounded-xl border border-dashed px-6 py-12 text-center text-sm text-muted-foreground">
      Aquí verás cada visita, invitación, mensaje y respuesta en cuanto la campaña empiece a moverse.
    </div>
  );

  return (
    <ol className="relative space-y-0 rounded-xl border bg-card p-2 sm:p-3">
      {rows.map((r) => {
        const m = META[r.kind] || META.visit;
        const Icon = r.ok ? m.icon : XCircle;
        const l = r.lead_id ? leads.get(r.lead_id) : undefined;
        const name = l ? ([l.first_name, l.last_name].filter(Boolean).join(" ") || l.public_identifier) : "un contacto";
        return (
          <li key={r.id} className="flex gap-3 rounded-lg px-2 py-2.5 hover:bg-muted/40">
            <span className={`mt-0.5 flex h-8 w-8 flex-shrink-0 items-center justify-center rounded-full ${r.ok ? m.cls : "bg-destructive/10 text-destructive"}`}><Icon className="h-4 w-4" /></span>
            <div className="min-w-0 flex-1">
              <p className="text-sm">
                {r.ok ? (r.kind === "accepted" || r.kind === "reply"
                  ? <><b className="font-medium">{l ? <a href={l.linkedin_url} target="_blank" rel="noopener noreferrer" className="hover:underline">{name}</a> : name}</b> {m.label.toLowerCase()}</>
                  : <>{m.label} <b className="font-medium">{l ? <a href={l.linkedin_url} target="_blank" rel="noopener noreferrer" className="hover:underline">{name}</a> : name}</b></>)
                  : <>No se pudo: {m.label.toLowerCase()} <b className="font-medium">{name}</b></>}
                {l?.company_name && <span className="text-muted-foreground"> · {l.company_name}</span>}
              </p>
              {r.text && <p className={`mt-1 line-clamp-3 whitespace-pre-wrap rounded-md px-2.5 py-1.5 text-xs leading-relaxed ${r.kind === "reply" ? "bg-amber-50 text-amber-950 dark:bg-amber-500/10 dark:text-amber-100" : "bg-muted/60 text-muted-foreground"}`}>{r.text}</p>}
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
