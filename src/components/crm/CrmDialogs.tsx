/* Ventanas del CRM: agendar en Google Calendar, importar CSV, nuevo contacto y ticket medio. */
import { useEffect, useMemo, useRef, useState } from "react";
import { addDays, format, isWeekend, startOfDay } from "date-fns";
import { es } from "date-fns/locale";
import { toast } from "sonner";
import { CalendarClock, Check, FileSpreadsheet, Loader2, Send, Sparkles, Upload } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import {
  CAMPAIGN_SEGMENTS, FIELD_LABEL, STAGES, buildImport, defaultCampaignName, segmentContacts, displayName, freeSlots, googleCalendarUrl, guessField, money, parseCsv, stageDef,
  type CampaignSegment, type CrmContact, type CrmField, type CrmMeeting, type CrmSettings, type CrmStage, type ParsedCsv,
} from "@/lib/crm";
import { loadBusy } from "@/lib/crm-api";
import { BTN_GHOST, BTN_PRIMARY, CrmAvatar, MUTED } from "./CrmUi";

const INPUT = "w-full rounded-[10px] border border-[#E4E4E7] bg-white px-3 py-2 text-[14px] outline-none transition focus:border-[#1D33FD] focus:ring-2 focus:ring-[#1D33FD]/15 dark:border-[#323C52] dark:bg-[#0F1420] dark:text-[#EFF1F5]";
const LABEL = "mb-1.5 block text-[12.5px] font-bold text-[#3F3F46] dark:text-[#C9D0E0]";
const DLG = "max-h-[92dvh] overflow-y-auto rounded-[20px] border-[#E6E6EF] p-0 dark:border-[#2A3346] dark:bg-[#121726] sm:max-w-[620px]";

function Head({ title, sub }: { title: string; sub: string }) {
  return (
    <div className="border-b border-[#EEEEF3] px-6 pb-4 pt-6 dark:border-[#232B3D]">
      <DialogTitle className="text-[21px] font-extrabold tracking-[-0.02em]">{title}</DialogTitle>
      <DialogDescription className={`mt-1 text-[14px] ${MUTED}`}>{sub}</DialogDescription>
    </div>
  );
}

/* ---------- Agendar ---------- */
const KINDS = [
  { key: "reunion", label: "Reunión", minutes: 30 },
  { key: "llamada", label: "Llamada", minutes: 15 },
  { key: "demo", label: "Demo", minutes: 45 },
] as const;

export interface ScheduleResult { start: Date; minutes: number; kindLabel: string; title: string; moveToMeeting: boolean }

export function ScheduleDialog({ contact, gcalConnected, onClose, onDone }: { contact: CrmContact | null; gcalConnected: boolean; onClose: () => void; onDone: (c: CrmContact, r: ScheduleResult) => Promise<void> }) {
  const [kind, setKind] = useState<(typeof KINDS)[number]>(KINDS[0]);
  const days = useMemo(() => { const out: Date[] = []; let d = startOfDay(new Date()); while (out.length < 8) { if (!isWeekend(d)) out.push(d); d = addDays(d, 1); } return out; }, []);
  const [day, setDay] = useState<Date>(days[0]);
  const [busy, setBusy] = useState<CrmMeeting[]>([]);
  const [slot, setSlot] = useState<Date | null>(null);
  const [customTime, setCustomTime] = useState("");
  const [title, setTitle] = useState("");
  const [details, setDetails] = useState("");
  const [move, setMove] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!contact) return;
    const first = displayName(contact).split(/\s+/)[0];
    setTitle(`${kind.label} con ${displayName(contact)}${contact.company ? ` (${contact.company})` : ""}`);
    setDetails(`Hola ${first}, te envío la invitación para lo que hablamos. Si te va mejor otra hora, dímelo y lo movemos.`);
    setMove(contact.stage === "interesado");
  }, [contact, kind]);
  useEffect(() => {
    if (!contact || !gcalConnected) { setBusy([]); return; }
    let off = false;
    void loadBusy(days[0], addDays(days[days.length - 1], 1)).then((b) => { if (!off) setBusy(b); });
    return () => { off = true; };
  }, [contact, gcalConnected, days]);

  const dayBusy = busy.filter((b) => startOfDay(new Date(b.start_at)).getTime() === day.getTime());
  const slots = freeSlots(day, dayBusy, kind.minutes);
  // La sugerencia de Funny: primer hueco a media mañana o primera hora de la tarde.
  const pick = slots.find((s) => [10, 11, 16].includes(s.getHours())) || slots[0] || null;
  useEffect(() => { setSlot(pick); setCustomTime(""); }, [day.getTime(), kind.key, busy.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const start = customTime ? (() => { const [h, m] = customTime.split(":").map(Number); const d = new Date(day); d.setHours(h || 0, m || 0, 0, 0); return d; })() : slot;

  const confirm = async () => {
    if (!contact || !start) { toast.error("Elige un hueco"); return; }
    // La ventana se abre aquí mismo, dentro del clic, para que el navegador no la bloquee.
    window.open(googleCalendarUrl({ title, start, minutes: kind.minutes, guest: contact.email, details }), "_blank", "noopener,noreferrer");
    setSaving(true);
    try { await onDone(contact, { start, minutes: kind.minutes, kindLabel: kind.label, title, moveToMeeting: move }); onClose(); }
    finally { setSaving(false); }
  };

  return (
    <Dialog open={!!contact} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className={DLG}>
        {contact && <>
          <Head title={`Agendar con ${displayName(contact).split(/\s+/)[0]}`} sub="Elige hueco y se abre Google Calendar con la invitación lista: pulsa Guardar y le llega al momento." />
          <div className="space-y-5 px-6 py-5">
            <div className="flex items-center gap-3 rounded-[14px] bg-[#F6F7FF] p-3 dark:bg-indigo-500/10">
              <CrmAvatar c={contact} size={40} />
              <div className="min-w-0"><p className="truncate text-[15px] font-bold">{displayName(contact)}</p><p className={`truncate text-[13px] ${MUTED}`}>{contact.email}</p></div>
            </div>
            <div>
              <span className={LABEL}>Tipo</span>
              <div className="flex gap-2">
                {KINDS.map((k) => (
                  <button key={k.key} type="button" onClick={() => setKind(k)} aria-pressed={kind.key === k.key}
                    className={`flex-1 rounded-[12px] border px-3 py-2.5 text-left transition ${kind.key === k.key ? "border-[#1D33FD] bg-[#EEF0FF] dark:bg-indigo-500/15" : "border-[#E4E4E7] hover:border-[#C9CBF5] dark:border-[#323C52]"}`}>
                    <b className="block text-[14px]">{k.label}</b><span className={`text-[12.5px] ${MUTED}`}>{k.minutes} min</span>
                  </button>
                ))}
              </div>
            </div>
            <div>
              <span className={LABEL}>Día</span>
              <div className="flex gap-1.5 overflow-x-auto pb-1">
                {days.map((d) => {
                  const on = d.getTime() === day.getTime();
                  return (
                    <button key={d.getTime()} type="button" onClick={() => setDay(d)} aria-pressed={on}
                      className={`min-w-[62px] rounded-[12px] border px-2 py-2 text-center transition ${on ? "border-transparent bg-[#18181B] text-white dark:bg-white dark:text-[#18181B]" : "border-[#E4E4E7] hover:border-[#C9CBF5] dark:border-[#323C52]"}`}>
                      <span className="block text-[11.5px] font-semibold capitalize opacity-70">{format(d, "EEE", { locale: es }).replace(".", "")}</span>
                      <b className="block text-[17px]">{format(d, "d")}</b>
                    </button>
                  );
                })}
              </div>
            </div>
            <div>
              <div className="flex items-baseline justify-between">
                <span className={LABEL}>Hora</span>
                <span className={`text-[12px] ${MUTED}`}>{gcalConnected ? `${dayBusy.length ? `${dayBusy.length} reunión${dayBusy.length > 1 ? "es" : ""} ese día · ` : ""}huecos libres según tu Google Calendar` : "Conecta Google Calendar en Seguimiento para ver tus huecos"}</span>
              </div>
              {slots.length === 0 ? <p className={`rounded-[12px] bg-[#F4F4F8] px-3 py-3 text-[13.5px] dark:bg-white/5 ${MUTED}`}>No quedan huecos ese día. Prueba otro o pon la hora a mano.</p> : (
                <div className="grid grid-cols-4 gap-1.5 sm:grid-cols-6">
                  {slots.map((s) => {
                    const on = !customTime && slot?.getTime() === s.getTime();
                    const funny = pick?.getTime() === s.getTime();
                    return (
                      <button key={s.getTime()} type="button" onClick={() => { setSlot(s); setCustomTime(""); }} aria-pressed={on}
                        className={`relative rounded-[10px] border py-2 text-[13.5px] font-bold transition ${on ? "border-[#1D33FD] bg-[#1D33FD] text-white" : "border-[#E4E4E7] hover:border-[#1D33FD] dark:border-[#323C52]"}`}>
                        {format(s, "H:mm")}
                        {funny && <Sparkles className={`absolute -right-1 -top-1 h-3.5 w-3.5 ${on ? "text-amber-300" : "text-[#6A1BFD]"}`} aria-label="Sugerencia de Funny" />}
                      </button>
                    );
                  })}
                </div>
              )}
              <label className={`mt-2 flex items-center gap-2 text-[13px] ${MUTED}`}>Otra hora:
                <input type="time" className={`${INPUT} !w-auto !py-1`} value={customTime} onChange={(e) => setCustomTime(e.target.value)} />
              </label>
            </div>
            <div className="grid gap-3">
              <label><span className={LABEL}>Título</span><input className={INPUT} value={title} onChange={(e) => setTitle(e.target.value)} /></label>
              <label><span className={LABEL}>Mensaje de la invitación</span><textarea className={`${INPUT} min-h-[70px]`} value={details} onChange={(e) => setDetails(e.target.value)} /></label>
            </div>
            {contact.stage === "interesado" && (
              <label className="flex items-center justify-between gap-3 rounded-[12px] border border-[#EEEEF3] px-3 py-2.5 dark:border-[#232B3D]">
                <span className="text-[13.5px]"><b>Mover a «Reunión»</b><span className={`block text-[12.5px] ${MUTED}`}>Pasa de Interesado a Reunión en el embudo</span></span>
                <Switch checked={move} onCheckedChange={setMove} />
              </label>
            )}
          </div>
          <div className="flex items-center justify-between gap-3 border-t border-[#EEEEF3] px-6 py-4 dark:border-[#232B3D]">
            <span className={`text-[13px] ${MUTED}`}>{start ? <><CalendarClock className="mr-1 inline h-4 w-4" />{format(start, "EEEE d 'de' MMMM, H:mm", { locale: es })}</> : "Sin hora"}</span>
            <div className="flex gap-2">
              <button type="button" className={BTN_GHOST} onClick={onClose}>Cancelar</button>
              <button type="button" className={BTN_PRIMARY} disabled={!start || saving} onClick={confirm}>{saving ? <Loader2 className="h-4 w-4 animate-spin" /> : <CalendarClock className="h-4 w-4" />}Abrir en Google Calendar</button>
            </div>
          </div>
        </>}
      </DialogContent>
    </Dialog>
  );
}

/* ---------- Importar ---------- */
export function ImportDialog({ open, onClose, onImport }: { open: boolean; onClose: () => void; onImport: (p: { drafts: ReturnType<typeof buildImport>["valid"]; stage: CrmStage; fileName: string }) => Promise<void> }) {
  const [file, setFile] = useState<{ name: string; data: ParsedCsv } | null>(null);
  const [map, setMap] = useState<CrmField[]>([]);
  const [stage, setStage] = useState<CrmStage>("cliente");
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => { if (!open) { setFile(null); setMap([]); setStage("cliente"); } }, [open]);

  const read = async (f: File) => {
    if (f.size > 15 * 1024 * 1024) { toast.error("El archivo es demasiado grande (máx. 15 MB)"); return; }
    if (/\.(xlsx|xls|numbers)$/i.test(f.name)) { toast.error("Guárdalo como CSV: en Excel o Google Sheets, Archivo → Descargar → CSV"); return; }
    const data = parseCsv(await f.text());
    if (!data.headers.length || !data.rows.length) { toast.error("El archivo está vacío o no es un CSV"); return; }
    const guessed = data.headers.map(guessField);
    if (!guessed.includes("email")) {
      // Sin cabecera reconocible: la columna que más parezca email.
      const idx = data.headers.findIndex((_, i) => data.rows.slice(0, 20).some((r) => /@/.test(r[i] || "")));
      if (idx >= 0) guessed[idx] = "email";
    }
    setFile({ name: f.name, data }); setMap(guessed);
  };
  const plan = useMemo(() => (file ? buildImport(file.data, map) : null), [file, map]);

  const go = async () => {
    if (!file || !plan?.valid.length) return;
    setBusy(true);
    try { await onImport({ drafts: plan.valid, stage, fileName: file.name }); onClose(); } finally { setBusy(false); }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className={`${DLG} sm:max-w-[720px]`}>
        <Head title="Importar contactos" sub="Sube tus clientes o leads de otro sitio (Excel, Google Sheets, HubSpot, Salesforce…) como CSV." />
        {!file ? (
          <div className="px-6 py-6">
            <button type="button" onClick={() => input.current?.click()}
              onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
              onDrop={(e) => { e.preventDefault(); setDrag(false); const f = e.dataTransfer.files?.[0]; if (f) void read(f); }}
              className={`flex w-full flex-col items-center justify-center gap-2 rounded-[16px] border-2 border-dashed px-6 py-12 text-center transition ${drag ? "border-[#1D33FD] bg-[#EEF0FF] dark:bg-indigo-500/10" : "border-[#D4D4DE] hover:border-[#1D33FD] dark:border-[#323C52]"}`}>
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-[#EEF0FF] text-[#1D33FD] dark:bg-indigo-500/15"><Upload className="h-6 w-6" /></span>
              <b className="text-[16px]">Arrastra tu archivo CSV o haz clic</b>
              <span className={`text-[13.5px] ${MUTED}`}>Necesita al menos una columna de email. El resto (nombre, empresa, teléfono, valor…) se detecta solo.</span>
            </button>
            <input ref={input} type="file" accept=".csv,.tsv,.txt,text/csv" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) void read(f); e.target.value = ""; }} />
            <p className={`mt-4 flex items-start gap-2 text-[13px] ${MUTED}`}><FileSpreadsheet className="mt-0.5 h-4 w-4 shrink-0" />En Excel o Google Sheets: Archivo → Descargar → Valores separados por comas (.csv). En HubSpot o Salesforce: Exportar contactos → CSV.</p>
          </div>
        ) : (
          <div className="space-y-5 px-6 py-5">
            <div className="flex items-center justify-between gap-3 rounded-[12px] bg-[#F6F7FF] px-3 py-2.5 dark:bg-indigo-500/10">
              <span className="flex min-w-0 items-center gap-2 text-[14px]"><FileSpreadsheet className="h-4 w-4 shrink-0 text-[#1D33FD]" /><b className="truncate">{file.name}</b><span className={MUTED}>· {file.data.rows.length} filas</span></span>
              <button type="button" className="text-[13px] font-semibold text-[#1D33FD] hover:underline" onClick={() => { setFile(null); setMap([]); }}>Cambiar</button>
            </div>
            <div>
              <span className={LABEL}>Columnas</span>
              <div className="max-h-[260px] overflow-y-auto rounded-[12px] border border-[#EEEEF3] dark:border-[#232B3D]">
                {file.data.headers.map((h, i) => (
                  <div key={i} className="flex items-center gap-3 border-b border-[#EEEEF3] px-3 py-2 last:border-0 dark:border-[#232B3D]">
                    <div className="min-w-0 flex-1"><p className="truncate text-[13.5px] font-semibold">{h || `Columna ${i + 1}`}</p><p className={`truncate text-[12px] ${MUTED}`}>{file.data.rows.slice(0, 3).map((r) => r[i]).filter(Boolean).join(" · ") || "—"}</p></div>
                    <select className={`${INPUT} !w-[160px] !py-1.5 text-[13px]`} value={map[i]} onChange={(e) => setMap((m) => m.map((x, j) => (j === i ? (e.target.value as CrmField) : x)))} aria-label={`Campo para ${h}`}>
                      {(Object.keys(FIELD_LABEL) as CrmField[]).map((f) => <option key={f} value={f}>{FIELD_LABEL[f]}</option>)}
                    </select>
                  </div>
                ))}
              </div>
            </div>
            <div>
              <span className={LABEL}>¿En qué etapa entran?</span>
              <div className="flex flex-wrap gap-1.5">
                {STAGES.map((s) => (
                  <button key={s.key} type="button" onClick={() => setStage(s.key)} aria-pressed={stage === s.key}
                    className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-bold transition ${stage === s.key ? "border-transparent text-white" : "border-[#E4E4E7] dark:border-[#323C52]"}`}
                    style={stage === s.key ? { background: s.color } : undefined}>
                    {stage !== s.key && <i className="h-2 w-2 rounded-full" style={{ background: s.color }} />}{s.label}
                  </button>
                ))}
              </div>
              <p className={`mt-1.5 text-[12.5px] ${MUTED}`}>{stage === "cliente" ? "Entran como clientes (cuentan como ganados)." : `Entran como «${stageDef(stage).label}».`} Los que ya estén en tu CRM no se duplican: solo se completan sus datos vacíos.</p>
            </div>
            {plan && (
              <div className="flex flex-wrap gap-2 text-[13px]">
                <span className="rounded-full bg-emerald-50 px-3 py-1 font-bold text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300"><Check className="mr-1 inline h-3.5 w-3.5" />{plan.valid.length} listos</span>
                {plan.invalid > 0 && <span className="rounded-full bg-rose-50 px-3 py-1 font-bold text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">{plan.invalid} sin email válido</span>}
                {plan.duplicatesInFile > 0 && <span className="rounded-full bg-amber-50 px-3 py-1 font-bold text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">{plan.duplicatesInFile} repetidos en el archivo</span>}
                {!map.includes("email") && <span className="rounded-full bg-rose-50 px-3 py-1 font-bold text-rose-700 dark:bg-rose-500/15 dark:text-rose-300">Elige qué columna es el email</span>}
              </div>
            )}
          </div>
        )}
        <div className="flex justify-end gap-2 border-t border-[#EEEEF3] px-6 py-4 dark:border-[#232B3D]">
          <button type="button" className={BTN_GHOST} onClick={onClose}>Cancelar</button>
          {file && <button type="button" className={BTN_PRIMARY} disabled={busy || !plan?.valid.length} onClick={go}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}Importar {plan?.valid.length || 0}</button>}
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ---------- Nuevo contacto ---------- */
export interface NewContactData { email: string; name: string; company: string; title: string; phone: string; linkedin: string; stage: CrmStage; value: number | null; note: string }
export function NewContactDialog({ open, onClose, onCreate }: { open: boolean; onClose: () => void; onCreate: (d: NewContactData) => Promise<boolean> }) {
  const empty: NewContactData = { email: "", name: "", company: "", title: "", phone: "", linkedin: "", stage: "interesado", value: null, note: "" };
  const [d, setD] = useState<NewContactData>(empty);
  const [valueStr, setValueStr] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setD(empty); setValueStr(""); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const set = (k: keyof NewContactData) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setD((v) => ({ ...v, [k]: e.target.value }));
  const ok = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(d.email.trim());
  const go = async () => {
    if (!ok) { toast.error("Pon un email válido"); return; }
    const n = valueStr.trim() ? Number(valueStr.replace(/\./g, "").replace(",", ".")) : null;
    if (n != null && (!Number.isFinite(n) || n < 0)) { toast.error("El valor tiene que ser un número"); return; }
    setBusy(true);
    try { if (await onCreate({ ...d, email: d.email.trim().toLowerCase(), value: n })) onClose(); } finally { setBusy(false); }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className={DLG}>
        <Head title="Nuevo contacto" sub="Añade un cliente o un lead que no venga de tus campañas." />
        <form className="grid grid-cols-2 gap-3 px-6 py-5" onSubmit={(e) => { e.preventDefault(); void go(); }}>
          <label className="col-span-2"><span className={LABEL}>Email *</span><input className={INPUT} type="email" value={d.email} onChange={set("email")} placeholder="nombre@empresa.com" autoFocus /></label>
          <label><span className={LABEL}>Nombre</span><input className={INPUT} value={d.name} onChange={set("name")} /></label>
          <label><span className={LABEL}>Empresa</span><input className={INPUT} value={d.company} onChange={set("company")} /></label>
          <label><span className={LABEL}>Cargo</span><input className={INPUT} value={d.title} onChange={set("title")} /></label>
          <label><span className={LABEL}>Teléfono</span><input className={INPUT} value={d.phone} onChange={set("phone")} /></label>
          <label className="col-span-2"><span className={LABEL}>LinkedIn</span><input className={INPUT} value={d.linkedin} onChange={set("linkedin")} placeholder="linkedin.com/in/…" /></label>
          <div className="col-span-2">
            <span className={LABEL}>Etapa</span>
            <div className="flex flex-wrap gap-1.5">
              {STAGES.map((s) => (
                <button key={s.key} type="button" onClick={() => setD((v) => ({ ...v, stage: s.key }))} aria-pressed={d.stage === s.key}
                  className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[13px] font-bold transition ${d.stage === s.key ? "border-transparent text-white" : "border-[#E4E4E7] dark:border-[#323C52]"}`}
                  style={d.stage === s.key ? { background: s.color } : undefined}>{s.label}</button>
              ))}
            </div>
          </div>
          <label><span className={LABEL}>Valor (€)</span><input className={INPUT} inputMode="decimal" value={valueStr} onChange={(e) => setValueStr(e.target.value)} placeholder="Vacío = ticket medio" /></label>
          <label className="col-span-2"><span className={LABEL}>Nota</span><textarea className={`${INPUT} min-h-[64px]`} value={d.note} onChange={set("note")} placeholder="Cómo le conociste, qué necesita…" /></label>
          <div className="col-span-2 mt-1 flex justify-end gap-2">
            <button type="button" className={BTN_GHOST} onClick={onClose}>Cancelar</button>
            <button type="submit" className={BTN_PRIMARY} disabled={busy || !ok}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}Añadir al CRM</button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/* ---------- Ticket medio ---------- */
export function TicketDialog({ open, settings, interested, interestedNoValue, onClose, onSave }: { open: boolean; settings: CrmSettings; interested: number; interestedNoValue: number; onClose: () => void; onSave: (s: CrmSettings) => Promise<void> }) {
  const [t, setT] = useState(String(settings.ticket_medio || ""));
  const [auto, setAuto] = useState(settings.auto_interesados);
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setT(settings.ticket_medio ? String(settings.ticket_medio) : ""); setAuto(settings.auto_interesados); } }, [open, settings]);
  const n = t.trim() ? Number(t.replace(/\./g, "").replace(",", ".")) : 0;
  const valid = Number.isFinite(n) && n >= 0;
  const go = async () => { if (!valid) { toast.error("Pon un número, por ejemplo 1500"); return; } setBusy(true); try { await onSave({ ticket_medio: n, auto_interesados: auto }); onClose(); } finally { setBusy(false); } };
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o) onClose(); }}>
      <DialogContent className={`${DLG} sm:max-w-[500px]`}>
        <Head title="Tu ticket medio" sub="Lo que te paga de media un cliente. Con él, el CRM calcula cuánto vale cada interesado y cuánto tienes en juego." />
        <div className="space-y-4 px-6 py-5">
          <label className="block">
            <span className={LABEL}>Ticket medio por cliente</span>
            <div className="relative"><input className={`${INPUT} pr-9 text-[20px] font-extrabold`} inputMode="decimal" value={t} onChange={(e) => setT(e.target.value)} placeholder="1500" autoFocus onKeyDown={(e) => { if (e.key === "Enter") void go(); }} /><span className={`absolute right-3 top-1/2 -translate-y-1/2 text-[18px] font-bold ${MUTED}`}>€</span></div>
          </label>
          <div className="rounded-[14px] bg-[linear-gradient(135deg,#EEF0FF,#F5EEFF)] p-4 dark:bg-[linear-gradient(135deg,rgba(29,51,253,.16),rgba(106,27,253,.16))]">
            <p className={`text-[13px] font-semibold ${MUTED}`}>Si cierras a tus interesados</p>
            <p className="mt-1 text-[15px]"><b>{interested}</b> interesados × <b>{money(valid ? n : 0)}</b></p>
            <p className="mt-0.5 bg-[linear-gradient(90deg,#1D33FD,#6A1BFD)] bg-clip-text text-[28px] dark:bg-[linear-gradient(90deg,#A5B0FF,#D2B8FF)] font-extrabold tracking-[-0.02em] text-transparent">{money((valid ? n : 0) * interestedNoValue)}{interestedNoValue !== interested ? " +" : ""}</p>
            {interestedNoValue !== interested && <p className={`text-[12px] ${MUTED}`}>Los que tienen valor propio cuentan con su valor.</p>}
          </div>
          <label className="flex items-center justify-between gap-3 rounded-[12px] border border-[#EEEEF3] px-3 py-2.5 dark:border-[#232B3D]">
            <span className="text-[13.5px]"><b>Interesados de Unibox al CRM</b><span className={`block text-[12.5px] ${MUTED}`}>Cada respuesta marcada como «Interesado» entra sola en la etapa Interesado</span></span>
            <Switch checked={auto} onCheckedChange={setAuto} />
          </label>
        </div>
        <div className="flex justify-end gap-2 border-t border-[#EEEEF3] px-6 py-4 dark:border-[#232B3D]">
          <button type="button" className={BTN_GHOST} onClick={onClose}>Cancelar</button>
          <button type="button" className={BTN_PRIMARY} disabled={busy || !valid} onClick={go}>{busy && <Loader2 className="h-4 w-4 animate-spin" />}Guardar</button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/* ---------- Crear campaña con interesados o clientes ---------- */
export function CampaignDialog({ open, contacts, onClose, onCreate }: {
  open: boolean; contacts: CrmContact[]; onClose: () => void;
  onCreate: (name: string, list: CrmContact[], onProgress: (done: number, total: number) => void) => Promise<void>;
}) {
  const [seg, setSeg] = useState<CampaignSegment>("interesados");
  const [name, setName] = useState(defaultCampaignName("interesados"));
  const [touched, setTouched] = useState(false);
  const [busy, setBusy] = useState<{ done: number; total: number } | null>(null);
  const counts = useMemo(() => Object.fromEntries(CAMPAIGN_SEGMENTS.map((s) => [s.key, segmentContacts(contacts, s.key)])) as Record<CampaignSegment, CrmContact[]>, [contacts]);
  useEffect(() => {
    if (!open) return;
    const first = CAMPAIGN_SEGMENTS.find((s) => counts[s.key].length)?.key || "interesados";
    setSeg(first); setName(defaultCampaignName(first)); setTouched(false); setBusy(null);
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const pick = (k: CampaignSegment) => { setSeg(k); if (!touched) setName(defaultCampaignName(k)); };
  const list = counts[seg] || [];
  const go = async () => {
    if (!name.trim() || !list.length || busy) return;
    setBusy({ done: 0, total: list.length });
    try { await onCreate(name.trim(), list, (done, total) => setBusy({ done, total })); }
    finally { setBusy(null); }
  };
  return (
    <Dialog open={open} onOpenChange={(o) => { if (!o && !busy) onClose(); }}>
      <DialogContent className={`${DLG} sm:max-w-[560px]`}>
        <Head title="Crear campaña" sub="Elige a quién escribir. Se crea una campaña con ellos como leads, con su nombre, empresa y cargo, y la abres para escribir la secuencia." />
        <div className="space-y-4 px-6 py-5">
          <div className="grid gap-2 sm:grid-cols-2" role="radiogroup" aria-label="A quién escribir">
            {CAMPAIGN_SEGMENTS.map((s) => {
              const n = counts[s.key].length;
              const on = s.key === seg;
              return (
                <button key={s.key} type="button" role="radio" aria-checked={on} disabled={!n || !!busy} onClick={() => pick(s.key)}
                  className={`rounded-[14px] border p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-45 ${on ? "border-[#1D33FD] bg-[#F3F4FF] ring-2 ring-[#1D33FD]/15 dark:border-[#7C8BFF] dark:bg-[#1D33FD]/15" : "border-[#E6E6EF] hover:border-[#C9CCF5] dark:border-[#2A3346]"}`}>
                  <span className="flex items-center justify-between gap-2"><b className="text-[14.5px]">{s.label}</b><span className={`rounded-full px-2 py-0.5 text-[12px] font-extrabold ${on ? "bg-[#1D33FD] text-white" : "bg-[#F1F1F5] text-[#3F3F46] dark:bg-[#232B3D] dark:text-[#C9D0E0]"}`}>{n}</span></span>
                  <span className={`mt-1 block text-[12.5px] leading-snug ${MUTED}`}>{s.sub}</span>
                </button>
              );
            })}
          </div>
          {list.length > 0 && (
            <div className="flex items-center gap-2">
              <div className="flex -space-x-2">{list.slice(0, 6).map((c) => <span key={c.id} className="rounded-full ring-2 ring-white dark:ring-[#121726]"><CrmAvatar c={c} size={28} /></span>)}</div>
              <span className={`text-[13px] ${MUTED}`}>{list.slice(0, 2).map((c) => displayName(c)).join(", ")}{list.length > 2 ? ` y ${list.length - 2} más` : ""}</span>
            </div>
          )}
          <label className="block">
            <span className={LABEL}>Nombre de la campaña</span>
            <input className={INPUT} value={name} onChange={(e) => { setName(e.target.value); setTouched(true); }} disabled={!!busy} onKeyDown={(e) => { if (e.key === "Enter") void go(); }} />
          </label>
          <p className={`rounded-[12px] bg-[#F7F7FA] px-3 py-2.5 text-[12.5px] leading-snug dark:bg-[#171D2C] ${MUTED}`}>
            Se crea en borrador: no se envía nada hasta que escribas la secuencia, elijas cuentas y la lances. Los que estén en Bloqueados no se añaden.
          </p>
          {busy && (
            <div aria-live="polite">
              <div className="h-2 overflow-hidden rounded-full bg-[#EEEEF3] dark:bg-[#232B3D]"><div className="h-full rounded-full bg-[linear-gradient(90deg,#1D33FD,#6A1BFD,#D001FB)] transition-all" style={{ width: `${busy.total ? Math.max(6, (busy.done / busy.total) * 100) : 6}%` }} /></div>
              <p className={`mt-1.5 text-[12.5px] ${MUTED}`}>Añadiendo leads… {busy.done} de {busy.total}</p>
            </div>
          )}
        </div>
        <div className="flex justify-end gap-2 border-t border-[#EEEEF3] px-6 py-4 dark:border-[#232B3D]">
          <button type="button" className={BTN_GHOST} onClick={onClose} disabled={!!busy}>Cancelar</button>
          <button type="button" className={BTN_PRIMARY} disabled={!!busy || !list.length || !name.trim()} onClick={go}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Send className="h-4 w-4" />}Crear con {list.length} lead{list.length === 1 ? "" : "s"}
          </button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
