import { Loader2, Plus, Trash2, ChevronRight } from "lucide-react";
import { cn } from "@/lib/utils";
import { haceCuanto, type ChatConversation } from "@/lib/chat-hub-client";
import { AiTile, TeamStack } from "@/components/chatbot/chat-ui";

/* Pestaña "Mensajes" del chat: las conversaciones guardadas (con el Asistente IA y con el equipo),
   la más reciente arriba, y "Nueva conversación". Sustituye al antiguo panel de historial. */
export function ChatMessagesList({ conversations, currentId, unreadId, loading, isVisitor, en = false, onOpen, onNew, onDelete }: {
  conversations: ChatConversation[];
  currentId: string | null;
  /** Conversación con respuestas del equipo sin leer (se pinta en negrita). */
  unreadId: string | null;
  loading: boolean;
  isVisitor: boolean;
  /** Visitante de la web en inglés. */
  en?: boolean;
  onOpen: (c: ChatConversation) => void;
  onNew: () => void;
  onDelete?: (id: string) => void;
}) {
  const t = (es: string, ing: string) => (en ? ing : es);
  return (
    <div className="flex min-h-0 flex-1 flex-col" aria-label={t("Mensajes", "Messages")}>
      <div className="flex shrink-0 items-center justify-between px-5 pb-3 pt-5">
        <h2 className="text-[22px] font-bold tracking-[-0.02em] text-[#18181B] dark:text-[#EFF1F5]">{t("Tus conversaciones", "Your conversations")}</h2>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">
        {loading && <div className="flex items-center justify-center gap-2 py-10 text-sm text-[#71717A] dark:text-[#9FA9C2]"><Loader2 className="h-4 w-4 animate-spin" /> {t("Cargando…", "Loading…")}</div>}
        {!loading && conversations.length === 0 && (
          <p className="px-4 py-10 text-center text-[14px] text-[#71717A] dark:text-[#9FA9C2]">{t("Todavía no tienes conversaciones. Empieza una nueva y Funny te ayuda.", "You don't have any conversations yet. Start one and Funny will help you.")}</p>
        )}
        <ul className="space-y-1.5">
          {!loading && conversations.map((c) => {
            const conEquipo = c.team_status === "open" || c.team_status === "closed";
            const sinLeer = unreadId === c.id;
            return (
              <li key={c.id} className={cn("group flex items-center gap-3 rounded-2xl bg-white dark:bg-[#161B2A] px-3 py-3 ring-1 ring-[#ECEAF7] dark:ring-[#504979] transition hover:-translate-y-px hover:shadow-[0_10px_24px_rgba(29,51,253,.12)]",
                c.id === currentId && "ring-[#C9CBF5] dark:ring-[#404382]")}>
                <button type="button" onClick={() => onOpen(c)} className="flex min-w-0 flex-1 items-center gap-3 text-left">
                  {conEquipo ? <TeamStack size={26} online={c.team_status === "open"} /> : <AiTile size={40} />}
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className={cn("truncate text-[14.5px] text-[#18181B] dark:text-[#EFF1F5]", sinLeer ? "font-bold" : "font-semibold")}>
                        {conEquipo ? t("Equipo de Funnyleads", "Funnyleads team") : t("Funny IA", "Funny AI")}
                      </span>
                      <span className={cn("shrink-0 text-[12px]", sinLeer ? "font-semibold text-[#6A1BFD] dark:text-[#A67BF7]" : "text-[#8A8FA8] dark:text-[#B0B3C4]")}>{haceCuanto(c.last_message_at, Date.now(), en)}</span>
                    </span>
                    <span className={cn("mt-0.5 block truncate text-[13.5px]", sinLeer ? "font-semibold text-[#18181B] dark:text-[#EFF1F5]" : "text-[#71717A] dark:text-[#9FA9C2]")}>
                      {c.title || t("Nueva conversación", "New conversation")}
                    </span>
                  </span>
                  {sinLeer ? <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#D001FB]" aria-label={t("Sin leer", "Unread")} /> : <ChevronRight className="h-4 w-4 shrink-0 text-[#C4C6D4]" aria-hidden="true" />}
                </button>
                {onDelete && (
                  <button type="button" onClick={() => onDelete(c.id)} aria-label="Borrar conversación"
                    className="rounded-lg p-1.5 text-[#8A8FA8] dark:text-[#B0B3C4] opacity-0 transition-opacity hover:text-[#D0115E] dark:hover:text-[#F478AA] focus:opacity-100 group-hover:opacity-100">
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
        {isVisitor && !loading && conversations.length > 0 && (
          <p className="px-3 pt-3 text-center text-[12px] text-[#8A8FA8] dark:text-[#B0B3C4]">{t("Como visitante sólo se guarda tu conversación actual en este navegador.", "As a visitor, only your current conversation is kept in this browser.")}</p>
        )}
      </div>
      <div className="shrink-0 px-5 pb-3">
        <button type="button" onClick={onNew}
          className="flex h-12 w-full items-center justify-center gap-2 rounded-[14px] bg-[linear-gradient(90deg,#1D33FD,#6A1BFD)] text-[15px] font-bold text-white shadow-[0_12px_28px_rgba(29,51,253,.3)] transition hover:-translate-y-px">
          <Plus className="h-[18px] w-[18px]" aria-hidden="true" /> {t("Nueva conversación", "New conversation")}
        </button>
      </div>
    </div>
  );
}
