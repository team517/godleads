import { useEffect, useState } from "react";
import { CalendarCheck2, CalendarPlus, Loader2, Plus, Sparkles, UserPlus, X } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { calendlyCall } from "@/components/settings/CalendlyCard";

/* «Reservar Calendly» en una conversación del Unibox (04-12-2026). Un clic hace todo el flujo: la IA lee
   el correo (hora o día pedidos, invitados, respuestas al formulario), se reserva en Calendly (que manda
   la invitación) y se envía al momento la respuesta para que la acepte, por el mismo camino que una
   respuesta normal. «Elegir hora…» abre el mismo flujo para revisarlo antes. Si el envío falla, el
   correo queda como borrador en el Unibox. */

interface Plan {
  event_type: { uri: string; name: string; duration: number };
  timezone: string;
  wants_meeting: boolean;
  requested: { start: string | null; day: string | null };
  language: string;
  slot: string | null;
  how: "exact" | "near" | "day" | "next" | null;
  slots: string[];
  invitee: { email: string; name: string; first_name: string };
  guests: string[];
  answers: { question: string; answer: string; position: number }[];
  missing: string[];
  sender_name: string;
}
interface Booking { status: string; start_time: string | null; source: string; error: string | null }

let connectedOnce: Promise<boolean> | null = null;
function isConnected(): Promise<boolean> {
  if (!connectedOnce) connectedOnce = (async () => {
    const { data, error } = await (supabase as any).rpc("my_calendly");
    return !error && !!data?.connected;
  })().catch(() => false);
  return connectedOnce;
}
/** Para tests y para cuando se conecta/desconecta en la misma sesión. */
export function resetCalendlyCache() { connectedOnce = null; }

const fmtSlot = (iso: string, tz: string) =>
  new Intl.DateTimeFormat("es-ES", { timeZone: tz, weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(new Date(iso)).replace(/\./g, "");
const fmtReq = (p: Plan["requested"], tz: string) => (p.start ? fmtSlot(p.start, tz) : p.day ? new Intl.DateTimeFormat("es-ES", { weekday: "long", day: "numeric", month: "long" }).format(new Date(`${p.day}T12:00:00Z`)) : "");

export function CalendlyBookPanel({ messageId, onBooked, onSend }: {
  messageId: string | null;
  /** Vuelve a mirar el borrador (si el envío no salió, ahí queda). */
  onBooked: () => void;
  /** Envía la respuesta en este hilo; true solo si ha salido de verdad. */
  onSend: (body: string) => Promise<boolean>;
}) {
  const [on, setOn] = useState(false);
  const [booking, setBooking] = useState<Booking | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [slot, setSlot] = useState("");
  const [guests, setGuests] = useState<string[]>([]);
  const [guestInput, setGuestInput] = useState("");
  const [answers, setAnswers] = useState<Plan["answers"]>([]);
  const [busy, setBusy] = useState<null | "plan" | "book" | "send">(null);

  useEffect(() => { void isConnected().then(setOn); }, []);
  useEffect(() => {
    setPlan(null); setBooking(null);
    if (!on || !messageId) return;
    void (async () => {
      const { data } = await (supabase as any).from("calendly_bookings").select("status, start_time, source, error").eq("inbox_message_id", messageId).maybeSingle();
      setBooking((data as Booking) || null);
    })();
  }, [on, messageId]);

  if (!on || !messageId) return null;

  const openPanel = (p: Plan) => {
    setPlan(p); setSlot(p.slot || p.slots[0] || ""); setGuests(p.guests);
    setAnswers([...p.answers, ...p.missing.map((q, i) => ({ question: q, answer: "", position: 100 + i }))]);
  };
  const getPlan = async (): Promise<Plan | null> => {
    setBusy("plan");
    try {
      const p = await calendlyCall<Plan>({ action: "plan", message_id: messageId });
      if (!p.slots.length || !p.slot) { toast.error("No hay huecos libres en tu Calendly en las próximas semanas."); return null; }
      return p;
    } catch (e: any) { toast.error(e.message); return null; }
    finally { setBusy(null); }
  };
  /** «Elegir hora…»: lo mismo, pero se revisa antes de reservar. */
  const propose = async () => { const p = await getPlan(); if (p) openPanel(p); };
  /** «Reservar Calendly»: todo de una vez. */
  const reserveNow = async () => {
    const p = await getPlan();
    if (!p) return;
    if (p.missing.length) { openPanel(p); toast.message(`Falta una respuesta obligatoria del formulario (${p.missing.join(", ")}): rellénala y reserva.`); return; }
    await doBook(p, p.slot!, p.guests, p.answers);
  };
  const addGuest = () => {
    const e = guestInput.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) { toast.error("Correo no válido"); return; }
    if (e !== plan?.invitee.email && !guests.includes(e)) setGuests((g) => [...g, e].slice(0, 10));
    setGuestInput("");
  };
  const doBook = async (p: Plan, start: string, gs: string[], ans: Plan["answers"]) => {
    setBusy("book");
    let r: { start_time: string; moved: boolean; draft: string; draft_id: string | null };
    try {
      r = await calendlyCall({
        action: "book", message_id: messageId, event_type: p.event_type.uri, start_time: start,
        name: p.invitee.name, first_name: p.invitee.first_name, guests: gs, answers: ans, language: p.language,
        sender_name: p.sender_name, how: start === p.slot ? p.how : null, requested: start === p.slot ? p.requested.start : null,
      });
    } catch (e: any) { toast.error(e.message); setBusy(null); return; }
    const when = fmtSlot(r.start_time, p.timezone);
    setBooking({ status: "booked", start_time: r.start_time, source: "manual", error: null });
    setPlan(null);
    // Reservada: ahora sale la respuesta para que acepte la invitación.
    setBusy("send");
    let sent = false;
    try { sent = await onSend(r.draft); } catch { sent = false; }
    if (sent && r.draft_id) {
      const now = new Date().toISOString();
      await supabase.from("auto_reply_log").update({ status: "sent", reviewed_at: now, sent_at: now }).eq("id", r.draft_id);
    }
    setBusy(null);
    if (sent) toast.success(`Reunión reservada (${when}) y correo enviado para que acepte la invitación.`);
    else toast.error(`Reunión reservada (${when}), pero el correo no salió: lo tienes como borrador aquí abajo.`);
    onBooked();
  };
  const book = () => { if (plan && slot) void doBook(plan, slot, guests, answers); };

  if (booking?.status === "booked" && booking.start_time) {
    return (
      <div className="mb-2.5 flex items-center gap-2 rounded-md border border-emerald-500/30 bg-emerald-500/5 px-3 py-2 text-xs text-emerald-800 dark:text-emerald-300">
        <CalendarCheck2 className="h-4 w-4 flex-shrink-0" />
        <span>Reunión agendada en Calendly: <b>{fmtSlot(booking.start_time, Intl.DateTimeFormat().resolvedOptions().timeZone)}</b>{booking.source === "auto" ? " (automática)" : ""}</span>
      </div>
    );
  }

  if (!plan) {
    const label = busy === "plan" ? "Buscando hueco…" : busy === "book" ? "Reservando…" : busy === "send" ? "Enviando correo…" : "Reservar Calendly";
    return (
      <div className="mb-2.5 flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={reserveNow} disabled={!!busy} className="h-7 gap-1.5 px-2.5 text-[11px]"
          title="Reserva la reunión en tu Calendly y le envía el correo para que acepte la invitación">
          {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <CalendarPlus className="h-3 w-3" />} {label}
        </Button>
        <button type="button" onClick={propose} disabled={!!busy} className="text-[11px] font-medium text-primary hover:underline disabled:opacity-50">Elegir hora…</button>
        {booking?.status === "failed" && booking.error && <span className="text-[11px] text-destructive">Último intento: {booking.error}</span>}
      </div>
    );
  }

  const tz = plan.timezone;
  const req = fmtReq(plan.requested, tz);
  const note = !plan.slot ? "No hay huecos libres."
    : plan.how === "exact" ? `Pidió ${req}: está libre ✓`
    : plan.how === "near" ? `Pidió ${req}, pero está ocupado: la hora libre más cercana ese día.`
    : plan.how === "day" ? `Pidió el ${req}: primer hueco libre de ese día.`
    : req ? `Pidió ${req} y no hay nada libre: el siguiente hueco.` : "No dijo hora: tu primer hueco libre a partir de mañana.";
  const slotOpts = plan.slots.includes(slot) || !slot ? plan.slots : [slot, ...plan.slots];

  return (
    <div className="mb-3 space-y-3 rounded-md border border-primary/25 bg-primary/[0.04] p-3">
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-primary"><CalendarPlus className="h-3.5 w-3.5" /> Agendar «{plan.event_type.name}» ({plan.event_type.duration} min)</p>
          <p className="mt-0.5 truncate text-[11px] text-muted-foreground">Con {plan.invitee.name} &lt;{plan.invitee.email}&gt;</p>
        </div>
        <Button variant="ghost" size="icon" className="h-5 w-5" onClick={() => setPlan(null)} aria-label="Cerrar"><X className="h-3 w-3" /></Button>
      </div>
      {!plan.wants_meeting && (
        <p className="rounded bg-amber-500/10 px-2 py-1 text-[11px] text-amber-800 dark:text-amber-300">La IA no ve claro que pida una reunión. Agéndala solo si lo tienes claro.</p>
      )}

      <div className="space-y-1">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Hora ({tz})</span>
        <Select value={slot} onValueChange={setSlot}>
          <SelectTrigger className="h-8 text-xs" aria-label="Hora de la reunión"><SelectValue placeholder="Sin huecos" /></SelectTrigger>
          <SelectContent className="max-h-72">
            {slotOpts.map((s) => <SelectItem key={s} value={s} className="text-xs">{fmtSlot(s, tz)}</SelectItem>)}
          </SelectContent>
        </Select>
        <p className="flex items-center gap-1 text-[11px] text-muted-foreground"><Sparkles className="h-3 w-3" /> {note}</p>
      </div>

      <div className="space-y-1">
        <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Invitados</span>
        <div className="flex flex-wrap items-center gap-1.5">
          {guests.length === 0 && <span className="text-[11px] text-muted-foreground">Nadie más.</span>}
          {guests.map((g) => (
            <span key={g} className="inline-flex items-center gap-1 rounded-md border border-primary/30 bg-primary/10 py-0.5 pl-2 pr-1 text-[11px] font-medium text-primary">
              {g}
              <button type="button" onClick={() => setGuests((l) => l.filter((x) => x !== g))} className="rounded-full p-0.5 hover:bg-destructive/10 hover:text-destructive" aria-label={`Quitar ${g}`}><X className="h-3 w-3" /></button>
            </span>
          ))}
          <span className="inline-flex items-center gap-1">
            <Input value={guestInput} onChange={(e) => setGuestInput(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addGuest(); } }}
              placeholder="añadir@correo.com" className="h-7 w-44 text-[11px]" aria-label="Añadir invitado" />
            <Button type="button" variant="ghost" size="icon" className="h-7 w-7" onClick={addGuest} disabled={!guestInput.trim() || guests.length >= 10} aria-label="Añadir invitado"><UserPlus className="h-3.5 w-3.5" /></Button>
          </span>
        </div>
      </div>

      {answers.length > 0 && (
        <div className="space-y-1.5">
          <span className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Respuestas del formulario</span>
          {answers.map((a, i) => (
            <label key={a.question} className="block space-y-0.5">
              <span className="block text-[11px] text-foreground/80">{a.question}</span>
              <Input value={a.answer} onChange={(e) => setAnswers((l) => l.map((x, k) => (k === i ? { ...x, answer: e.target.value } : x)))} className="h-7 text-[11px]" />
            </label>
          ))}
        </div>
      )}
      {answers.some((a) => !a.answer.trim() && plan.missing.includes(a.question)) && <p className="text-[11px] text-destructive">Rellena las respuestas obligatorias que faltan.</p>}

      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="sm" className="h-7 text-xs" onClick={() => setPlan(null)}>Cancelar</Button>
        <Button size="sm" className="h-7 gap-1.5 text-xs" onClick={book} disabled={!slot || !!busy || answers.some((a) => !a.answer.trim() && plan.missing.includes(a.question))}>
          {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Plus className="h-3 w-3" />} Reservar y enviar
        </Button>
      </div>
    </div>
  );
}
