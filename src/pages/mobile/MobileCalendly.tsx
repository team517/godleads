import { useEffect, useState } from "react";
import { CalendarCheck2, CalendarPlus, Check, Loader2, Sparkles, UserPlus, X } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { calendlyCall } from "@/components/settings/CalendlyCard";
import { fmtSlot, isCalendlyConnected, type CalendlyPlan } from "@/components/unibox/CalendlyBookPanel";
import { Sheet } from "./ui";

/* «Reservar Calendly» en la conversación de correo del móvil (04-12-2026). El mismo flujo que en el
   ordenador: la IA lee el correo (hora o día pedidos, invitados, respuestas del formulario), se reserva
   en Calendly (que manda la invitación) y el correo para que la acepte se abre ya escrito en «Responder»:
   lo envía el usuario. «Elegir hora» abre una hoja para revisarlo antes de reservar. */

const BLUE = "#006BFF";
/** «mar, 8 dic, 10:00» → «Mar, 8 dic, 10:00» (sólo la primera letra). */
const when = (iso: string, tz: string) => { const t = fmtSlot(iso, tz); return t.charAt(0).toUpperCase() + t.slice(1); };
type Notify = (text: string, tone?: "ok" | "error") => void;

export function MobileCalendly({ messageId, messageIds, notify, onDraft }: {
  /** El último correo que nos llegó en la conversación (de él lee la IA). */
  messageId: string | null;
  /** Todos los de la conversación: si alguno ya tiene reunión, se enseña. */
  messageIds: string[];
  notify: Notify;
  onDraft: (body: string) => void;
}) {
  const [on, setOn] = useState(false);
  const [booked, setBooked] = useState<string | null>(null);
  const [plan, setPlan] = useState<CalendlyPlan | null>(null);
  const [slot, setSlot] = useState("");
  const [moreSlots, setMoreSlots] = useState(false);
  const [guests, setGuests] = useState<string[]>([]);
  const [guestInput, setGuestInput] = useState("");
  const [answers, setAnswers] = useState<CalendlyPlan["answers"]>([]);
  const [busy, setBusy] = useState<null | "plan" | "book">(null);
  const idsKey = messageIds.join(",");

  useEffect(() => { void isCalendlyConnected().then(setOn); }, []);
  useEffect(() => {
    setBooked(null);
    if (!on || !idsKey) return;
    let alive = true;
    void (async () => {
      const { data } = await (supabase as unknown as { from: (t: string) => any }).from("calendly_bookings") // eslint-disable-line @typescript-eslint/no-explicit-any
        .select("start_time").in("inbox_message_id", idsKey.split(",").slice(0, 200)).eq("status", "booked")
        .order("start_time", { ascending: false }).limit(1);
      const row = (data || [])[0] as { start_time: string | null } | undefined;
      if (alive) setBooked(row?.start_time || null);
    })();
    return () => { alive = false; };
  }, [on, idsKey]);

  if (!on || !messageId) return null;

  const tzLocal = Intl.DateTimeFormat().resolvedOptions().timeZone;
  if (booked) {
    return (
      <div className="col-span-2 flex h-[44px] items-center gap-2 rounded-[13px] border border-[#BDEBD3] bg-[#EEFBF4] px-3.5 text-[14px] text-[#126B43]">
        <CalendarCheck2 className="h-[18px] w-[18px] shrink-0" />
        <span className="min-w-0 truncate">Reunión agendada · <b>{when(booked, tzLocal)}</b></span>
      </div>
    );
  }

  const getPlan = async (): Promise<CalendlyPlan | null> => {
    setBusy("plan");
    try {
      const p = await calendlyCall<CalendlyPlan>({ action: "plan", message_id: messageId });
      if (!p.slots.length || !p.slot) { notify("No hay huecos libres en tu Calendly en las próximas semanas.", "error"); return null; }
      return p;
    } catch (e) { notify((e as Error).message, "error"); return null; }
    finally { setBusy(null); }
  };
  const openPanel = (p: CalendlyPlan) => {
    setPlan(p); setSlot(p.slot || p.slots[0] || ""); setGuests(p.guests); setMoreSlots(false); setGuestInput("");
    setAnswers([...p.answers, ...p.missing.map((q, i) => ({ question: q, answer: "", position: 100 + i }))]);
  };
  const doBook = async (p: CalendlyPlan, start: string, gs: string[], ans: CalendlyPlan["answers"]) => {
    setBusy("book");
    try {
      const r = await calendlyCall<{ start_time: string; moved: boolean; draft: string }>({
        action: "book", message_id: messageId, event_type: p.event_type.uri, start_time: start,
        name: p.invitee.name, first_name: p.invitee.first_name, guests: gs, answers: ans, language: p.language,
        sender_name: p.sender_name, how: start === p.slot ? p.how : null, requested: start === p.slot ? p.requested.start : null,
      });
      setBooked(r.start_time);
      setPlan(null);
      notify(`Reunión reservada (${when(r.start_time, p.timezone)}). Revisa el correo y dale a enviar.`);
      onDraft(r.draft);
    } catch (e) {
      notify((e as Error).message, "error");
    } finally {
      setBusy(null);
    }
  };
  const reserveNow = async () => {
    const p = await getPlan();
    if (!p) return;
    if (p.missing.length) { openPanel(p); notify(`Falta una respuesta obligatoria (${p.missing.join(", ")}): rellénala y reserva.`); return; }
    await doBook(p, p.slot!, p.guests, p.answers);
  };
  const choose = async () => { const p = await getPlan(); if (p) openPanel(p); };
  const addGuest = () => {
    const e = guestInput.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) { notify("Correo no válido", "error"); return; }
    if (e !== plan?.invitee.email && !guests.includes(e)) setGuests((g) => [...g, e].slice(0, 10));
    setGuestInput("");
  };

  const missingEmpty = !!plan && answers.some((a) => !a.answer.trim() && plan.missing.includes(a.question));
  const tz = plan?.timezone || tzLocal;
  const slotList = plan ? (plan.slots.includes(slot) || !slot ? plan.slots : [slot, ...plan.slots]) : [];
  const visibleSlots = moreSlots ? slotList : slotList.slice(0, 8);
  const req = plan ? (plan.requested.start ? fmtSlot(plan.requested.start, tz) : plan.requested.day || "") : "";
  const note = !plan ? "" : plan.how === "exact" ? `Pidió ${req}: está libre ✓`
    : plan.how === "near" ? `Pidió ${req}, pero está ocupado: la hora libre más cercana ese día.`
    : plan.how === "day" ? "Primer hueco libre del día que pidió."
    : req ? `Pidió ${req} y no hay nada libre: el siguiente hueco.` : "No dijo hora: tu primer hueco libre a partir de mañana.";

  return (
    <>
      <div className="col-span-2 flex gap-2.5">
        <button type="button" onClick={() => void reserveNow()} disabled={!!busy}
          className="m-press flex h-[44px] min-w-0 flex-1 items-center justify-center gap-2 rounded-[13px] border bg-white text-[15px] font-semibold disabled:opacity-60"
          style={{ borderColor: "#CFE0FF", color: BLUE, boxShadow: "0 1px 2px rgba(0,107,255,.06), 0 4px 14px rgba(0,107,255,.08)" }}>
          {busy && !plan ? <Loader2 className="m-spin h-[18px] w-[18px]" /> : <CalendarPlus className="h-[18px] w-[18px]" strokeWidth={2} />}
          <span className="truncate">{busy === "plan" && !plan ? "Buscando hueco…" : busy === "book" && !plan ? "Reservando…" : "Reservar Calendly"}</span>
        </button>
        <button type="button" onClick={() => void choose()} disabled={!!busy}
          className="m-press m-btn-outline flex h-[44px] shrink-0 items-center justify-center rounded-[13px] px-3.5 text-[14.5px] font-semibold text-[#3A4163] disabled:opacity-60">
          Elegir hora
        </button>
      </div>

      <Sheet open={!!plan} onClose={() => { if (busy !== "book") setPlan(null); }} title="Agendar reunión">
        {plan && (
          <div className="space-y-4 px-2 pb-2">
            <div className="rounded-[14px] px-3.5 py-3" style={{ background: "#EEF4FF" }}>
              <p className="text-[15px] font-semibold" style={{ color: BLUE }}>{plan.event_type.name} · {plan.event_type.duration} min</p>
              <p className="mt-0.5 truncate text-[13.5px] text-[#4A5175]">Con {plan.invitee.name} &lt;{plan.invitee.email}&gt;</p>
              {!plan.wants_meeting && <p className="mt-2 rounded-[9px] bg-[#FFF4DE] px-2.5 py-1.5 text-[12.5px] text-[#8A5A00]">La IA no ve claro que pida una reunión. Agéndala solo si lo tienes claro.</p>}
            </div>

            <div>
              <p className="px-1 text-[12px] font-semibold uppercase tracking-wide text-[#7A809B]">Hora</p>
              <p className="mt-1 flex items-start gap-1.5 px-1 text-[13px] text-[#6E7491]"><Sparkles className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: BLUE }} />{note}</p>
              <div className="mt-2 grid grid-cols-2 gap-2">
                {visibleSlots.map((s) => {
                  const sel = s === slot;
                  return (
                    <button key={s} type="button" onClick={() => setSlot(s)} aria-pressed={sel}
                      className="m-press flex h-[44px] items-center justify-center gap-1.5 rounded-[12px] border px-2 text-[14px] font-medium"
                      style={sel ? { background: BLUE, borderColor: BLUE, color: "#fff" } : { background: "#fff", borderColor: "#E3E7F2", color: "#1B2140" }}>
                      {sel && <Check className="h-4 w-4 shrink-0" strokeWidth={2.6} />}<span className="truncate">{when(s, tz)}</span>
                    </button>
                  );
                })}
              </div>
              {slotList.length > 8 && !moreSlots && (
                <button type="button" onClick={() => setMoreSlots(true)} className="mt-2 w-full py-1.5 text-center text-[14px] font-semibold" style={{ color: BLUE }}>
                  Ver más horas ({slotList.length - 8})
                </button>
              )}
            </div>

            <div>
              <p className="px-1 text-[12px] font-semibold uppercase tracking-wide text-[#7A809B]">Invitados</p>
              <div className="mt-2 flex flex-wrap gap-1.5">
                {guests.length === 0 && <span className="px-1 text-[13.5px] text-[#8A90AC]">Nadie más.</span>}
                {guests.map((g) => (
                  <span key={g} className="flex h-[32px] max-w-full items-center gap-1.5 rounded-[9px] bg-[#E9F1FF] pl-2.5 pr-1 text-[13.5px] text-[#1B2140]">
                    <span className="min-w-0 truncate">{g}</span>
                    <button type="button" aria-label={`Quitar ${g}`} onClick={() => setGuests((l) => l.filter((x) => x !== g))} className="flex h-6 w-6 items-center justify-center rounded-md text-[#4A5694]"><X className="h-3.5 w-3.5" /></button>
                  </span>
                ))}
              </div>
              <div className="mt-2 flex gap-2">
                <input value={guestInput} onChange={(e) => setGuestInput(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addGuest(); } }}
                  placeholder="añadir@correo.com" type="email" inputMode="email" autoCapitalize="none" autoCorrect="off" aria-label="Añadir invitado"
                  className="h-11 min-w-0 flex-1 rounded-[12px] border border-[#E3E7F2] bg-[#F8F9FD] px-3 text-[16px] outline-none focus:border-[#AFC8FF]" />
                <button type="button" onClick={addGuest} disabled={!guestInput.trim() || guests.length >= 10} aria-label="Añadir invitado"
                  className="m-press m-btn-outline flex h-11 w-11 shrink-0 items-center justify-center rounded-[12px] disabled:opacity-50" style={{ color: BLUE }}>
                  <UserPlus className="h-[18px] w-[18px]" />
                </button>
              </div>
            </div>

            {answers.length > 0 && (
              <div className="space-y-2">
                <p className="px-1 text-[12px] font-semibold uppercase tracking-wide text-[#7A809B]">Respuestas del formulario</p>
                {answers.map((a, i) => (
                  <label key={a.question} className="block">
                    <span className="block px-1 pb-1 text-[13.5px] text-[#3A4163]">{a.question}{plan.missing.includes(a.question) && <span className="text-[#E5354F]"> *</span>}</span>
                    <input value={a.answer} onChange={(e) => setAnswers((l) => l.map((x, k) => (k === i ? { ...x, answer: e.target.value } : x)))}
                      className="h-11 w-full rounded-[12px] border border-[#E3E7F2] bg-[#F8F9FD] px-3 text-[16px] outline-none focus:border-[#AFC8FF]" />
                  </label>
                ))}
                {missingEmpty && <p className="px-1 text-[13px] text-[#E5354F]">Rellena las respuestas obligatorias que faltan.</p>}
              </div>
            )}

            <button type="button" onClick={() => { if (plan && slot) void doBook(plan, slot, guests, answers); }} disabled={!slot || !!busy || missingEmpty}
              className="m-press flex h-[50px] w-full items-center justify-center gap-2 rounded-[14px] text-[16px] font-semibold text-white disabled:opacity-50"
              style={{ background: BLUE, boxShadow: "0 8px 20px rgba(0,107,255,.28)" }}>
              {busy === "book" ? <Loader2 className="m-spin h-5 w-5" /> : <CalendarPlus className="h-5 w-5" />} Reservar
            </button>
            <p className="px-1 text-center text-[12.5px] text-[#8A90AC]">Calendly le manda la invitación y el correo para que la acepte se abre en «Responder».</p>
          </div>
        )}
      </Sheet>
    </>
  );
}
