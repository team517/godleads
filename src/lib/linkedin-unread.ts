import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";

// LinkedIn sin leer (28-11-2026): conversaciones con algún mensaje sin leer. Lo usan la pestaña
// LinkedIn de la Unibox y el contador de la Unibox en el menú. Cuando la bandeja de LinkedIn marca
// algo como leído, avisa con este evento para que el contador baje al momento.
export const LINKEDIN_UNREAD_EVENT = "onepulso:linkedin_unread_changed";

export function notifyLinkedInUnreadChanged() {
  try { window.dispatchEvent(new Event(LINKEDIN_UNREAD_EVENT)); } catch { /* SSR */ }
}

export function useLinkedInUnread(enabled: boolean): number {
  const [n, setN] = useState(0);
  useEffect(() => {
    if (!enabled) { setN(0); return; }
    let alive = true;
    const load = async () => {
      const { count } = await (supabase as any).from("linkedin_chats").select("id", { count: "exact", head: true }).neq("unread_count", 0).is("hidden_at", null);
      if (alive) setN(count || 0);
    };
    void load();
    const t = setInterval(() => { if (!document.hidden) void load(); }, 30_000);
    const onChange = () => void load();
    window.addEventListener(LINKEDIN_UNREAD_EVENT, onChange);
    document.addEventListener("visibilitychange", onChange);
    return () => { alive = false; clearInterval(t); window.removeEventListener(LINKEDIN_UNREAD_EVENT, onChange); document.removeEventListener("visibilitychange", onChange); };
  }, [enabled]);
  return n;
}
