import DOMPurify from "dompurify";
import { AlertTriangle, CalendarClock, Loader2, Paperclip, Pencil, Send, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { textToHtmlBody } from "@/lib/mime-headers";
import { whenLabel } from "@/lib/schedule-send";

export interface ScheduledReply {
  id: string;
  account_id: string;
  to_email: string;
  subject: string | null;
  body_text: string;
  attachment_names: string[] | null;
  cc: string[] | null;
  send_at: string;
  status: "pending" | "sending" | "sent" | "failed" | "cancelled";
  error: string | null;
}

const CHIP = "inline-flex items-center gap-1 rounded-md px-2 py-[3px] text-[10.5px] font-semibold leading-none whitespace-nowrap";

/**
 * Una respuesta programada dentro del hilo (27-11-2026): se ve como la tuya ya enviada, pero con
 * borde discontinuo y "Se enviará el lunes 30 nov a las 9:00". Mientras espera se puede enviar ya,
 * editar (vuelve al cuadro de respuesta) o cancelar; si falló, dice por qué y se puede reintentar.
 */
export function ScheduledReplyCard({ item, fromEmail, bodyClassName, busy, onSendNow, onEdit, onCancel }: {
  item: ScheduledReply;
  fromEmail?: string;
  bodyClassName: string;
  busy: boolean;
  onSendNow: () => void;
  onEdit: () => void;
  onCancel: () => void;
}) {
  const when = new Date(item.send_at);
  const failed = item.status === "failed";
  const sending = item.status === "sending";
  const html = DOMPurify.sanitize(textToHtmlBody(item.body_text || ""));
  const files = item.attachment_names || [];
  const cc = item.cc || [];

  return (
    <div className={`rounded-md border border-dashed shadow-rest ${failed ? "border-destructive/50 bg-destructive/5" : "border-primary/40 bg-primary/5"}`}>
      <div className="flex items-center gap-2.5 border-b border-dashed border-border/60 px-3 py-3 sm:gap-3 sm:px-5 sm:py-3.5">
        <div className={`flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full ${failed ? "bg-destructive/10 text-destructive" : "bg-primary/10 text-primary"}`}>
          {failed ? <AlertTriangle className="h-3.5 w-3.5" /> : <CalendarClock className="h-4 w-4" />}
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-sm font-semibold text-foreground">Yo</span>
            {failed ? (
              <span className={`${CHIP} bg-red-100 text-red-700 dark:bg-red-500/20 dark:text-red-300`}>No se pudo enviar</span>
            ) : sending ? (
              <span className={`${CHIP} bg-primary/15 text-primary`}><Loader2 className="h-2.5 w-2.5 animate-spin" /> Enviando…</span>
            ) : (
              <span className={`${CHIP} bg-primary/15 text-primary`}><CalendarClock className="h-2.5 w-2.5" /> Programado</span>
            )}
            {fromEmail && <span className="truncate text-xs text-muted-foreground">desde &lt;{fromEmail}&gt;</span>}
          </div>
          <p className={`mt-0.5 text-xs font-medium ${failed ? "text-destructive" : "text-primary"}`}>
            {failed
              ? (item.error || "El servidor no lo aceptó.")
              : `Se enviará ${whenLabel(when)}`}
          </p>
        </div>
        <span className="flex-shrink-0 whitespace-nowrap text-[11px] text-muted-foreground">
          {when.toLocaleString("es", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}
        </span>
      </div>
      <div className="px-3 py-4 sm:px-5 sm:py-5 md:px-8 md:py-6">
        {html
          ? <div className={bodyClassName} dangerouslySetInnerHTML={{ __html: html }} />
          : <p className="text-sm italic text-muted-foreground">Sin texto, solo adjuntos.</p>}
        {(files.length > 0 || cc.length > 0) && (
          <div className="mt-3 flex flex-wrap items-center gap-1.5">
            {files.map((f, i) => (
              <span key={`${f}-${i}`} className="inline-flex max-w-[240px] items-center gap-1 rounded-md border border-border/60 bg-background px-2 py-0.5 text-[11px] text-foreground">
                <Paperclip className="h-3 w-3 flex-shrink-0 text-muted-foreground" /><span className="truncate">{f}</span>
              </span>
            ))}
            {cc.length > 0 && <span className="text-[11px] text-muted-foreground">También a: {cc.join(", ")}</span>}
          </div>
        )}
        {!sending && (
          <div className="mt-4 flex flex-wrap items-center justify-end gap-1.5">
            <Button variant="ghost" size="sm" className="h-8 gap-1.5 text-xs text-muted-foreground hover:text-destructive" disabled={busy} onClick={onCancel}>
              <X className="h-3.5 w-3.5" /> {failed ? "Descartar" : "Cancelar"}
            </Button>
            <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" disabled={busy} onClick={onEdit}>
              <Pencil className="h-3.5 w-3.5" /> Editar
            </Button>
            <Button size="sm" className="h-8 gap-1.5 text-xs" disabled={busy} onClick={onSendNow}>
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
              {failed ? "Reintentar ahora" : "Enviar ahora"}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
