import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { formatPhone } from "../../../supabase/functions/_shared/whatsapp";
import { WhatsAppLogo } from "./WhatsAppLogo";

export interface WaAccountLite { id: string; name: string | null; phone: string | null; status: string }

/** WhatsApp conectados del usuario (para el paso "WhatsApp" de LinkedIn y las campañas de WhatsApp). */
export function useWaAccounts() {
  const { user } = useAuth();
  const [accs, setAccs] = useState<WaAccountLite[] | null>(null);
  useEffect(() => {
    if (!user) return;
    let alive = true;
    void (supabase as any).from("whatsapp_accounts").select("id, name, phone, status").eq("user_id", user.id).eq("status", "ok").order("created_at")
      .then(({ data }: { data: WaAccountLite[] | null }) => { if (alive) setAccs(data || []); });
    return () => { alive = false; };
  }, [user]);
  return accs;
}

export const waAccountLabel = (a: Pick<WaAccountLite, "name" | "phone">) => [a.name, a.phone ? formatPhone(a.phone) : null].filter(Boolean).join(" · ") || "WhatsApp";

export function WaAccountSelect({ value, onChange, accounts, disabled, className = "" }: {
  value: string | null | undefined; onChange: (id: string) => void; accounts: WaAccountLite[] | null; disabled?: boolean; className?: string;
}) {
  const current = accounts?.find((a) => a.id === value);
  return (
    <Select value={value || ""} onValueChange={onChange} disabled={disabled || !accounts?.length}>
      <SelectTrigger className={`h-10 gap-2 rounded-xl bg-background text-sm font-medium text-foreground ${className}`} aria-label="Número de WhatsApp">
        <div className="flex min-w-0 items-center gap-2">
          <WhatsAppLogo size={22} className="flex-shrink-0 rounded-md" />
          {current ? <span className="truncate">{waAccountLabel(current)}</span>
            : <div className="truncate text-muted-foreground"><SelectValue placeholder={accounts === null ? "Cargando…" : accounts.length ? "Elige el WhatsApp" : "No tienes WhatsApp conectado"} /></div>}
        </div>
      </SelectTrigger>
      <SelectContent className="max-h-72">
        {(accounts || []).map((a) => <SelectItem key={a.id} value={a.id}>{waAccountLabel(a)}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}
