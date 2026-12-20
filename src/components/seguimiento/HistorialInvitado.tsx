import { useEffect, useState } from "react";
import { AlertTriangle, CheckCircle2, ChevronDown, Clock, Hand, Loader2, Mail, Video } from "lucide-react";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { cn } from "@/lib/utils";
import { gcalCall } from "@/components/settings/GoogleCalendarCard";

/* Historial de correos de un invitado (09-12-2026, petición del dueño: «ver el historial de mensajes que
   se le ha enviado haciendo clic al prospecto»). Todo lo enviado a esa persona, de esta reunión y de otras. */

export interface HistItem {
  id: number; at: string; kind: string; name: string | null; from_email: string | null; subject: string | null; body: string | null;
  approx: boolean; ok: boolean; error: string | null; manual: boolean; this_meeting: boolean;
  meeting: { summary: string | null; start_at: string } | null;
}
interface HistResp {
  attendee: { email: string; name: string | null; partstat: string };
  meeting: { summary: string | null; start_at: string; meeting_url: string | null };
  items: HistItem[];
  next: { id: string; name: string; at: string } | null;
}

export const KIND_NAME: Record<string, string> = {
  ask: "Pedir que acepte", thanks: "Gracias", nudge: "Insistir en que acepte", r1d: "Recordatorio del día antes", r30: "Empezamos en 30 minutos", flow: "Paso del flujo",
};
const STATE_LABEL: Record<string, string> = { "NEEDS-ACTION": "Sin aceptar", TENTATIVE: "Quizá", ACCEPTED: "Aceptada", DECLINED: "Rechazada" };
const when = (iso: string) => new Date(iso).toLocaleString("es-ES", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

export function HistorialInvitado({ meetingId, onClose }: { meetingId: string | null; onClose: () => void }) {
  const [data, setData] = useState<HistResp | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState<number | null>(null);

  useEffect(() => {
    if (!meetingId) return;
    setData(null); setError(null); setOpen(null);
    gcalCall<HistResp>({ action: "history", id: meetingId })
      .then((r) => { setData(r); const last = r.items[r.items.length - 1]; if (last) setOpen(last.id); })
      .catch((e: Error) => setError(e.message));
  }, [meetingId]);

  const sent = data?.items.filter((i) => i.ok).length || 0;

  return (
    <Sheet open={!!meetingId} onOpenChange={(v) => { if (!v) onClose(); }}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-lg">
        <SheetHeader className="text-left">
          <SheetTitle>{data?.attendee.name || data?.attendee.email || "Historial"}</SheetTitle>
          <SheetDescription>
            {data ? <>{data.attendee.name && <>{data.attendee.email} · </>}{STATE_LABEL[data.attendee.partstat] || data.attendee.partstat} · {sent} correo{sent === 1 ? "" : "s"} enviado{sent === 1 ? "" : "s"}</> : "Correos que se le han enviado"}
          </SheetDescription>
        </SheetHeader>

        {error && <p className="mt-4 flex items-start gap-2 rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-950/40 dark:text-red-300"><AlertTriangle className="mt-0.5 h-4 w-4" /> {error}</p>}
        {!data && !error && <p className="mt-6 flex items-center gap-2 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Cargando historial…</p>}

        {data && (
          <div className="mt-4 space-y-4">
            <div className="rounded-xl border border-border px-3 py-2.5 text-sm">
              <p className="font-medium">{data.meeting.summary || "Reunión"}</p>
              <p className="text-xs text-muted-foreground">{when(data.meeting.start_at)}</p>
              {data.meeting.meeting_url && <a href={data.meeting.meeting_url} target="_blank" rel="noreferrer" className="mt-1 inline-flex items-center gap-1 text-xs text-primary hover:underline"><Video className="h-3 w-3" /> Enlace de la reunión</a>}
            </div>

            {!data.items.length ? (
              <p className="rounded-xl border border-dashed border-border px-3 py-6 text-center text-sm text-muted-foreground">Todavía no se le ha enviado ningún correo.</p>
            ) : (
              <ol className="relative space-y-3">
                {data.items.map((it, i) => {
                  const isOpen = open === it.id;
                  return (
                    <li key={it.id} className="relative pl-8">
                      {i < data.items.length - 1 && <span className="absolute left-[11px] top-7 h-[calc(100%-8px)] w-px bg-border" aria-hidden />}
                      <span className={cn("absolute left-0 top-1.5 flex h-6 w-6 items-center justify-center rounded-full", it.ok ? "bg-primary/10 text-primary" : "bg-red-500/10 dark:bg-[rgba(239,68,68,0.15)] text-red-600 dark:text-[#EB8484]")}>
                        {it.ok ? <Mail className="h-3.5 w-3.5" /> : <AlertTriangle className="h-3.5 w-3.5" />}
                      </span>
                      <button type="button" className="w-full rounded-xl border border-border text-left" onClick={() => setOpen(isOpen ? null : it.id)} aria-expanded={isOpen}>
                        <div className="flex items-start gap-2 px-3 py-2">
                          <div className="min-w-0 flex-1">
                            <p className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
                              <span className="font-semibold text-foreground">{it.name || KIND_NAME[it.kind] || it.kind}</span>
                              <span>{when(it.at)}</span>
                              {it.manual && <span className="inline-flex items-center gap-0.5"><Hand className="h-3 w-3" /> a mano</span>}
                              {!it.ok && <span className="font-semibold text-red-600 dark:text-[#EB8484]">No se pudo enviar</span>}
                            </p>
                            <p className="truncate text-sm">{it.subject || "(sin asunto)"}</p>
                            {!it.this_meeting && it.meeting && <p className="text-[11px] text-muted-foreground">De otra reunión: {it.meeting.summary || "Reunión"} · {when(it.meeting.start_at)}</p>}
                          </div>
                          <ChevronDown className={cn("mt-1 h-4 w-4 flex-shrink-0 text-muted-foreground transition-transform", isOpen && "rotate-180")} />
                        </div>
                        {isOpen && (
                          <div className="space-y-2 border-t border-border px-3 py-2.5">
                            {it.from_email && <p className="text-[11px] text-muted-foreground">Desde {it.from_email}</p>}
                            {it.error && <p className="text-xs text-red-600 dark:text-[#EB8484]">{it.error}</p>}
                            <p className="whitespace-pre-wrap text-sm leading-relaxed">{it.body || "(sin texto guardado)"}</p>
                            {it.approx && <p className="text-[11px] italic text-muted-foreground">Texto aproximado: los correos de antes del 9 de diciembre no guardaban el texto exacto, se muestra con la plantilla.</p>}
                          </div>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ol>
            )}

            {data.next && (
              <p className="flex items-center gap-2 rounded-xl bg-amber-500/10 dark:bg-[rgba(245,158,11,0.15)] px-3 py-2 text-sm text-amber-800 dark:text-amber-300">
                <Clock className="h-4 w-4 flex-shrink-0" /> Próximo: <b>{data.next.name}</b> · {when(data.next.at)}
              </p>
            )}
            {data.attendee.partstat === "ACCEPTED" && <p className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-400"><CheckCircle2 className="h-3.5 w-3.5" /> Ha aceptado: el flujo de seguimiento se ha parado.</p>}
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
