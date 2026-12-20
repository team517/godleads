/* Mini botón de CRM en Unibox (20-12-2026): junto al contacto del correo abierto.
   · Ya está en el CRM → «En CRM · Etapa», abre su ficha.
   · No está → «Añadir al CRM» (destacado si la respuesta es «Interesado»).
   Si las tablas del CRM aún no existen, no se pinta nada. */
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Loader2, Plus } from "lucide-react";
import { useAuth } from "@/contexts/AuthContext";
import { CrmNotReady, createContact, findByEmail } from "@/lib/crm-api";
import { stageDef, type CrmStage } from "@/lib/crm";

type Known = { stage: CrmStage } | null | "off";
const cache = new Map<string, Known>();

export function UniboxCrmButton({ email, fromName, company, title, campaignId, campaignName, leadId, interested, onOpen }: {
  email: string; fromName?: string | null; company?: string | null; title?: string | null; campaignId?: string | null; campaignName?: string | null;
  leadId?: string | null; interested: boolean; onOpen: (email: string) => void;
}) {
  const { user } = useAuth();
  const key = email.trim().toLowerCase();
  const [known, setKnown] = useState<Known | undefined>(() => cache.get(key));
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let off = false;
    setKnown(cache.get(key));
    findByEmail(key)
      .then((c) => { const v: Known = c ? { stage: c.stage } : null; cache.set(key, v); if (!off) setKnown(v); })
      .catch((e) => { if (e instanceof CrmNotReady) { cache.set(key, "off"); if (!off) setKnown("off"); } });
    return () => { off = true; };
  }, [key]);

  if (known === "off" || known === undefined || !user) return null;

  if (known) {
    const s = stageDef(known.stage);
    return (
      <button type="button" onClick={() => onOpen(key)} title="Abrir su ficha en el CRM"
        className="ml-2 mt-2 inline-flex items-center gap-1.5 rounded-lg border border-border/60 bg-card px-2.5 py-1 text-[12.5px] font-semibold text-foreground transition-colors hover:bg-muted/60">
        <i className="h-2 w-2 rounded-full" style={{ background: s.color }} />En CRM · {s.label}
      </button>
    );
  }

  const add = async () => {
    setBusy(true);
    try {
      const { contact } = await createContact(user.id, {
        email: key, name: fromName || null, company: company || null, title: title || null, stage: "interesado",
        source: campaignId ? "campana" : "unibox", source_label: campaignName || null, campaign_id: campaignId || null, lead_id: leadId || null,
      });
      const v: Known = { stage: contact.stage }; cache.set(key, v); setKnown(v);
      toast.success("Añadido al CRM", { description: "Pulsa «En CRM» para abrir su ficha." });
    } catch { toast.error("No se pudo añadir al CRM"); }
    setBusy(false);
  };
  return (
    <button type="button" onClick={add} disabled={busy} title="Añadir este contacto a tu CRM"
      className={`ml-2 mt-2 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[12.5px] font-bold transition ${interested
        ? "bg-[linear-gradient(90deg,#1D33FD,#6A1BFD)] text-white shadow-[0_6px_14px_rgba(29,51,253,.25)] hover:-translate-y-px"
        : "border border-border/60 bg-card text-foreground hover:bg-muted/60"}`}>
      {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}Añadir al CRM
    </button>
  );
}
