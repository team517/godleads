import type { ComponentType } from "react";
import { Eye, Mail, MessageSquare, Rss, UserPlus } from "lucide-react";
import type { StepKind } from "@/lib/linkedin";
import { WhatsAppGlyph } from "@/components/whatsapp/WhatsAppLogo";

/** Icono y color de cada tipo de paso (editor de secuencia y plantillas). */
export const STEP_ICON: Record<StepKind, ComponentType<{ className?: string }>> = {
  visit: Eye, invite: UserPlus, message: MessageSquare, email: Mail, whatsapp: WhatsAppGlyph, follow: Rss,
};
export const STEP_TONE: Record<StepKind, string> = {
  visit: "bg-sky-50 text-sky-600 ring-sky-100 dark:bg-sky-500/15 dark:text-sky-300 dark:ring-sky-500/20",
  invite: "bg-violet-50 text-primary ring-violet-100 dark:bg-violet-500/15 dark:text-violet-300 dark:ring-violet-500/20",
  message: "bg-emerald-50 text-emerald-600 ring-emerald-100 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-500/20",
  email: "bg-amber-50 text-amber-600 ring-amber-100 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-500/20",
  whatsapp: "bg-green-50 text-[#1DA851] ring-green-100 dark:bg-green-500/15 dark:text-green-300 dark:ring-green-500/20",
  follow: "bg-rose-50 text-rose-600 ring-rose-100 dark:bg-rose-500/15 dark:text-rose-300 dark:ring-rose-500/20",
};
