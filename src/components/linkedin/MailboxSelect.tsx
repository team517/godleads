import { useEffect, useState } from "react";
import { Mail } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";

export interface Mailbox { id: string; email: string }

/** Buzones de correo conectados del usuario (para el paso "Correo" de LinkedIn). */
export function useMailboxes() {
  const { user } = useAuth();
  const [boxes, setBoxes] = useState<Mailbox[] | null>(null);
  useEffect(() => {
    if (!user) return;
    let alive = true;
    void (supabase as any).from("email_accounts").select("id, email").eq("user_id", user.id).eq("status", "connected").order("email").limit(1000)
      .then(({ data }: { data: Mailbox[] | null }) => { if (alive) setBoxes(data || []); });
    return () => { alive = false; };
  }, [user]);
  return boxes;
}

export function MailboxSelect({ value, onChange, boxes, disabled, className = "" }: {
  value: string | null | undefined; onChange: (id: string) => void; boxes: Mailbox[] | null; disabled?: boolean; className?: string;
}) {
  const current = boxes?.find((b) => b.id === value);
  return (
    <Select value={value || ""} onValueChange={onChange} disabled={disabled || !boxes?.length}>
      <SelectTrigger className={`h-10 gap-2 rounded-xl bg-background text-sm font-medium text-foreground ${className}`} aria-label="Buzón de correo">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-6 w-6 flex-shrink-0 items-center justify-center rounded-md bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300"><Mail className="h-3.5 w-3.5" /></span>
          {current ? <span className="truncate">{current.email}</span>
            : <div className="truncate text-muted-foreground"><SelectValue placeholder={boxes === null ? "Cargando buzones…" : boxes.length ? "Elige el buzón del correo" : "No tienes buzones conectados"} /></div>}
        </div>
      </SelectTrigger>
      <SelectContent className="max-h-72">
        {(boxes || []).map((b) => <SelectItem key={b.id} value={b.id}>{b.email}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}
