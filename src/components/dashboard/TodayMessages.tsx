import { useEffect, useState, useRef } from "react";
import { Inbox } from "lucide-react";
import { FlCard } from "@/components/fl/kit";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { toast } from "@/hooks/use-toast";
import { formatDistanceToNow } from "date-fns";
import { es } from "date-fns/locale";
import { useNavigate } from "react-router-dom";
import { getNotificationVolume, isNotificationEnabled } from "@/components/layout/Topbar";
import { hasWarmupCodes, isBounceOrFailure, detectLangHeuristic } from "@/lib/inbox-filters";

interface InboxMessage {
  id: string;
  from_email: string;
  from_name: string | null;
  subject: string | null;
  body_text: string | null;
  received_at: string;
  is_read: boolean;
  labels: string[] | null;
  lead_id: string | null;
  campaign_id: string | null;
}

/** Same clean-bandeja filter the Unibox uses: no warmup codes, no bounce/noise senders,
 *  and no clearly-foreign mail from senders that aren't real leads. Keeps the dashboard
 *  glance showing only genuine replies. */
export function isRealMessage(m: Partial<InboxMessage>): boolean {
  if (isBounceOrFailure(m.from_email || "")) return false;
  if (hasWarmupCodes(m.subject || "", m.body_text || "")) return false;
  // The dashboard glance shows ONLY genuine campaign replies. Warmup traffic is
  // inbound between your own mailboxes and is NEVER linked to a lead/campaign, so
  // require a link — that alone removes all warmup (and any stray cold inbound).
  if (!(m.lead_id || m.campaign_id)) return false;
  return true;
}

const createNotificationSound = () => {
  const audio = new Audio("/notification.mp3");
  audio.volume = getNotificationVolume();
  return audio;
};

export default function TodayMessages() {
  const { user } = useAuth();
  const [messages, setMessages] = useState<InboxMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const initialLoadDone = useRef(false);
  const navigate = useNavigate();

  const fetchToday = async () => {
    if (!user) return;
    const todayStart = new Date();
    todayStart.setHours(0, 0, 0, 0);

    const { data, error } = await supabase
      .from("inbox_messages")
      .select("id, from_email, from_name, subject, body_text, received_at, is_read, labels, lead_id, campaign_id")
      .eq("user_id", user.id)
      .eq("is_archived", false)
      // Only real campaign replies (linked to a lead/campaign) — excludes warmup at
      // the DB level so it never fills the window.
      .or("lead_id.not.is.null,campaign_id.not.is.null")
      .gte("received_at", todayStart.toISOString())
      .order("received_at", { ascending: false })
      .limit(80); // fetch extra, then drop bounces/noise before showing 20

    // Un fallo de la consulta no es "no hay mensajes hoy": se conserva lo que ya se veía.
    if (error) {
      console.warn("TodayMessages: no se pudo cargar la bandeja:", error.message);
      setLoading(false);
      return;
    }
    setMessages(((data as InboxMessage[]) || []).filter(isRealMessage).slice(0, 20));
    setLoading(false);
    if (!initialLoadDone.current) initialLoadDone.current = true;
  };

  useEffect(() => {
    if (!user) return;
    fetchToday();

    const channel = supabase
      .channel("today-messages-dashboard")
      .on(
        "postgres_changes",
        {
          event: "INSERT",
          schema: "public",
          table: "inbox_messages",
          filter: `user_id=eq.${user.id}`,
        },
        (payload) => {
          const msg = payload.new as InboxMessage;
          const todayStart = new Date();
          todayStart.setHours(0, 0, 0, 0);
          // Skip warmup / bounce / foreign noise — never show it or ping for it.
          if (new Date(msg.received_at) >= todayStart && !(msg as any).is_archived && isRealMessage(msg)) {
            setMessages((prev) => [msg, ...prev].slice(0, 20));

            // Sound + toast notification
            if (initialLoadDone.current && isNotificationEnabled()) {
              const notifSound = createNotificationSound();
              notifSound.play().catch(() => {});
              toast({
                title: "Nuevo mensaje",
                description: `${msg.from_name || msg.from_email}: ${msg.subject || "(sin asunto)"}`,
              });
            }
          }
        }
      )
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  }, [user]);

  // Smartlead-style label chip: soft hue-100 tint + hue-700 text, rectangular (6px radius),
  // same hue map as the Unibox (categoryConfig). "IA" is an internal marker, never shown.
  const labelColor = (label: string) => {
    switch (label) {
      case "Interesado": return "bg-[#E7F6EE] text-[#0C7A4B] dark:bg-emerald-500/20 dark:text-emerald-300";
      case "Pregunta": return "bg-[#EEF0FF] text-[#1D33FD] dark:bg-sky-500/20 dark:text-sky-300";
      case "No interesado": return "bg-[#F4F4F5] text-[#52525B] dark:bg-red-500/20 dark:text-red-300";
      case "No contactar": return "bg-[#FDECEC] text-[#B42318] dark:bg-rose-500/20 dark:text-rose-300";
      case "Derivado": return "bg-[#FFF4E5] text-[#B45309] dark:bg-amber-500/20 dark:text-amber-300";
      case "Fuera / Auto": return "bg-[#FFF4E5] text-[#B45309] dark:bg-pink-500/20 dark:text-pink-300";
      case "Reunión": return "bg-[#F1EEFF] text-[#6A1BFD] dark:bg-violet-500/20 dark:text-violet-300";
      default: return "bg-muted text-muted-foreground";
    }
  };

  return (
    <FlCard className="flex flex-col">
      <div className="flex items-center gap-2 px-5 pb-3 pt-5">
        <span className="text-[18px] font-semibold">Respuestas de hoy</span>
        {messages.length > 0 && <span className="rounded-full bg-[#1D33FD] px-2 py-0.5 text-[12px] font-bold text-white">{messages.length}</span>}
        <button onClick={() => navigate("/unibox")} className="ml-auto text-[14px] font-semibold text-[#1D33FD] dark:text-[#7B87F7] hover:underline">
          Abrir Unibox →
        </button>
      </div>
      {loading ? (
        <div className="space-y-2 px-5 pb-5">{[0, 1, 2].map((i) => <div key={i} className="h-14 animate-pulse rounded-xl bg-muted/60" />)}</div>
      ) : messages.length === 0 ? (
        <div className="flex flex-col items-center justify-center px-5 pb-8 pt-4 text-center">
          <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#EEF0FF] dark:bg-[#1D234E] text-[#1D33FD] dark:text-[#7B87F7]"><Inbox className="h-6 w-6" /></span>
          <p className="mt-3 text-[15px] font-semibold">Aún no ha respondido nadie hoy</p>
          <p className="mt-0.5 text-[14px] text-[#71717A] dark:text-[#9FA9C2]">Las respuestas de tus campañas aparecerán aquí al momento.</p>
        </div>
      ) : (
        <div className="max-h-[360px] divide-y divide-[#F0F0F4] overflow-y-auto border-t border-[#F0F0F4] dark:divide-border dark:border-border">
          {messages.map((msg) => (
            <button
              key={msg.id}
              onClick={() => navigate("/unibox")}
              className="flex w-full items-start gap-3 px-5 py-3 text-left transition-colors last:rounded-b-2xl hover:bg-[#FAFAFC] dark:hover:bg-secondary/40"
            >
              <span className={`mt-[7px] h-2 w-2 shrink-0 rounded-full ${!msg.is_read ? "bg-[#1D33FD]" : "bg-transparent"}`} />
              <span className="min-w-0 flex-1">
                <span className="flex items-center gap-2">
                  <span className={`truncate text-[15px] ${!msg.is_read ? "font-semibold" : "font-medium"}`}>{msg.from_name || msg.from_email}</span>
                  {(msg.labels || []).filter((l) => l !== "IA").slice(0, 2).map((l) => (
                    <span key={l} className={`inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[12px] font-semibold ${labelColor(l)}`}>{l}</span>
                  ))}
                </span>
                <span className="block truncate text-[13.5px] text-[#71717A] dark:text-[#9FA9C2]">{msg.subject || "(sin asunto)"}</span>
              </span>
              <span className="mt-0.5 whitespace-nowrap text-[12.5px] text-[#71717A] dark:text-[#9FA9C2]">
                {formatDistanceToNow(new Date(msg.received_at), { addSuffix: true, locale: es })}
              </span>
            </button>
          ))}
        </div>
      )}
    </FlCard>
  );
}
