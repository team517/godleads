import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CalendarClock, Loader2, Send, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { whenLabel } from "@/lib/schedule-send";

/* Mensajes programados en un chat de WhatsApp o LinkedIn (30-11-2026). Se guardan en
   chat_scheduled_messages y los envía send-scheduled-chats (cada minuto) desde la cuenta del chat. */

export type ChatChannel = "whatsapp" | "linkedin";
export interface ScheduledChatMsg { id: string; text: string; send_at: string; status: "pending" | "sending" | "sent" | "failed" | "cancelled"; error: string | null }

export function useChatScheduled(channel: ChatChannel, chatRef: string | null) {
  const [items, setItems] = useState<ScheduledChatMsg[]>([]);
  const reload = useCallback(async () => {
    if (!chatRef) { setItems([]); return; }
    const { data } = await (supabase as any).from("chat_scheduled_messages").select("id, text, send_at, status, error")
      .eq("chat_ref", chatRef).eq("channel", channel).in("status", ["pending", "sending", "failed"]).order("send_at");
    setItems((data || []) as ScheduledChatMsg[]);
  }, [channel, chatRef]);
  useEffect(() => { void reload(); }, [reload]);
  // Mientras haya alguno pendiente, se mira cada 20 s (para verlo pasar a enviado).
  useEffect(() => {
    if (!items.length) return;
    const t = setInterval(() => { if (!document.hidden) void reload(); }, 20_000);
    return () => clearInterval(t);
  }, [items.length, reload]);

  const schedule = useCallback(async (text: string, when: Date): Promise<boolean> => {
    if (!chatRef) return false;
    const { data: u } = await supabase.auth.getUser();
    if (!u?.user) { toast.error("Vuelve a iniciar sesión."); return false; }
    const { error } = await (supabase as any).from("chat_scheduled_messages").insert({ user_id: u.user.id, channel, chat_ref: chatRef, text, send_at: when.toISOString() });
    if (error) { toast.error(`No se pudo programar: ${error.message}`); return false; }
    toast.success(`Se enviará ${whenLabel(when)}`, { icon: <CalendarClock className="h-4 w-4" /> });
    await reload();
    return true;
  }, [channel, chatRef, reload]);

  const cancel = useCallback(async (id: string) => {
    const { error } = await (supabase as any).from("chat_scheduled_messages").update({ status: "cancelled" }).eq("id", id);
    if (error) toast.error(error.message); else { toast.success("Mensaje programado cancelado"); await reload(); }
  }, [reload]);

  return { items, reload, schedule, cancel };
}

/** Los programados al final de la conversación: "Se enviará el lunes a las 9:00", con Enviar ya y Cancelar. */
export function ScheduledBubbles({ items, onCancel, onSendNow, tone }: {
  items: ScheduledChatMsg[];
  onCancel: (id: string) => void;
  /** Lo envía ya (y quita el programado). */
  onSendNow: (m: ScheduledChatMsg) => Promise<void>;
  tone: "whatsapp" | "linkedin";
}) {
  const [busy, setBusy] = useState<string | null>(null);
  if (!items.length) return null;
  return (
    <div className="mt-3 space-y-2">
      {items.map((m) => (
        <div key={m.id} className="flex justify-end">
          <div className={`max-w-[82%] rounded-2xl border-2 border-dashed px-3.5 py-2 text-sm shadow-sm sm:max-w-[70%] ${m.status === "failed" ? "border-destructive/40 bg-destructive/5" : tone === "whatsapp" ? "border-[#25D366]/50 dark:border-[rgba(107,229,153,0.5)] bg-[#d9fdd3]/60 dark:bg-[rgba(38,76,32,0.6)]/30" : "border-[#0280BA]/40 bg-[#0280BA]/5 dark:bg-[rgba(2,128,186,0.075)]"}`}>
            <p className="whitespace-pre-wrap break-words text-foreground/90">{m.text}</p>
            <div className="mt-1.5 flex flex-wrap items-center justify-end gap-2 text-[11px]">
              {m.status === "failed"
                ? <span className="flex items-center gap-1 text-destructive"><AlertTriangle className="h-3 w-3" /> No salió: {m.error || "error"}</span>
                : <span className="flex items-center gap-1 font-medium text-muted-foreground">{m.status === "sending" ? <Loader2 className="h-3 w-3 animate-spin" /> : <CalendarClock className="h-3 w-3" />}{m.status === "sending" ? "Enviando…" : `Se enviará ${whenLabel(new Date(m.send_at))}`}</span>}
              {m.status !== "sending" && (
                <>
                  <Button variant="ghost" size="sm" className="h-6 gap-1 px-2 text-[11px]" disabled={busy === m.id}
                    onClick={async () => { setBusy(m.id); try { await onSendNow(m); } finally { setBusy(null); } }}>
                    {busy === m.id ? <Loader2 className="h-3 w-3 animate-spin" /> : <Send className="h-3 w-3" />} Enviar ya
                  </Button>
                  <Button variant="ghost" size="sm" className="h-6 gap-1 px-2 text-[11px] text-muted-foreground hover:text-destructive" onClick={() => onCancel(m.id)}>
                    <X className="h-3 w-3" /> {m.status === "failed" ? "Quitar" : "Cancelar"}
                  </Button>
                </>
              )}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
