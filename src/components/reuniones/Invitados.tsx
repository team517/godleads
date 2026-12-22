/* «Añadir invitados» en la página de reservas: un botón que abre un hueco para poner más emails. Cada uno se
   vuelve una ficha al escribir una coma, un espacio, Intro o al salir; también se puede pegar una lista entera. */
import { useEffect, useRef, useState } from "react";
import { isEmail, MAX_GUESTS, splitEmails, type Lang } from "../../../supabase/functions/_shared/booking";
import { Ic } from "./ui";

const T = {
  es: { add: "Añadir invitados", label: "Emails de tus invitados", help: "También les llega la invitación. Sepáralos con comas.", ph: "ana@empresa.com", off: (e: string) => `Quitar a ${e}`, bad: (e: string) => `«${e}» no parece un email. Revísalo.`, max: `Puedes añadir hasta ${MAX_GUESTS} invitados.`, own: "Tu email ya está incluido." },
  en: { add: "Add guests", label: "Your guests' emails", help: "They get the invitation too. Separate them with commas.", ph: "ana@company.com", off: (e: string) => `Remove ${e}`, bad: (e: string) => `“${e}” doesn't look like an email. Please check it.`, max: `You can add up to ${MAX_GUESTS} guests.`, own: "Your email is already included." },
} as const;
export interface GuestList { list: string[]; text: string }
export type GuestIssue = { kind: "bad"; text: string } | { kind: "max" | "own" } | null;

/** Pasa a la lista lo que haya escrito. Lo que no vale se queda en el hueco, para corregirlo. Pura. */
export function addGuests(g: GuestList, own: string): { next: GuestList; issue: GuestIssue } {
  const me = own.trim().toLowerCase(), found = [...new Set(splitEmails(g.text))], bad = found.filter((e) => !isEmail(e));
  const fresh = found.filter((e) => isEmail(e) && e !== me && !g.list.includes(e)), room = MAX_GUESTS - g.list.length, extra = fresh.slice(room);
  return { next: { list: [...g.list, ...fresh.slice(0, room)], text: [...bad, ...extra].join(", ") }, issue: bad.length ? { kind: "bad", text: bad[0] } : extra.length ? { kind: "max" } : found.includes(me) ? { kind: "own" } : null };
}

export function Invitados({ value, own, lang, issue, onChange }: { value: GuestList; own: string; lang: Lang; issue: GuestIssue; onChange: (g: GuestList, issue: GuestIssue) => void }) {
  const t = T[lang], [open, setOpen] = useState(value.list.length > 0 || !!value.text), input = useRef<HTMLInputElement>(null), asked = useRef(false);
  useEffect(() => { if (open && asked.current) input.current?.focus(); }, [open]);
  const commit = (text = value.text) => { if (!text.trim()) return; const r = addGuests({ list: value.list, text }, own); onChange(r.next, r.issue); };
  if (!open) return <div><button type="button" className="pb-add" onClick={() => { asked.current = true; setOpen(true); }}><Ic n="plus" s={17} w={2.4} />{t.add}</button></div>;
  const text = issue ? (issue.kind === "bad" ? t.bad(issue.text) : t[issue.kind]) : "";
  return (
    <div>
      <label htmlFor="pb-guests" className="rz-lb" style={{ fontSize: 15 }}>{t.label}</label>
      <div className={`pb-chips${issue && issue.kind !== "own" ? " rz-inv" : ""}`} onClick={(e) => { if (e.target === e.currentTarget) input.current?.focus(); }}>
        {value.list.map((e) => <span key={e} className="rz-tag rz-in"><span style={{ overflowWrap: "anywhere", minWidth: 0 }}>{e}</span><button type="button" aria-label={t.off(e)} onClick={() => { onChange({ ...value, list: value.list.filter((x) => x !== e) }, null); input.current?.focus(); }}><Ic n="x" s={13} w={2.6} /></button></span>)}
        <input ref={input} id="pb-guests" className="rz-bare" type="text" inputMode="email" autoComplete="off" autoCapitalize="none" spellCheck={false} aria-describedby="pb-guests-h" aria-invalid={!!issue && issue.kind !== "own"} placeholder={value.list.length ? "" : t.ph} value={value.text}
          onChange={(e) => { const v = e.target.value; if (/[,;\s]$/.test(v) && v.trim()) commit(v); else onChange({ ...value, text: v }, null); }}
          onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); commit(); } else if (e.key === "Backspace" && !value.text && value.list.length) onChange({ ...value, list: value.list.slice(0, -1) }, null); }}
          onPaste={(e) => { const v = e.clipboardData.getData("text"); if (/[@]/.test(v)) { e.preventDefault(); commit(`${value.text} ${v}`); } }}
          onBlur={() => commit()} />
      </div>
      <p id="pb-guests-h" role={text ? "alert" : undefined} className={text ? (issue?.kind === "own" ? "rz-t2" : "rz-err") : "rz-mu"} style={{ fontSize: 14, marginTop: 7, lineHeight: 1.4 }}>{text || t.help}</p>
    </div>
  );
}
