import { useMemo, useState } from "react";
import { ChevronDown, Search, MessageSquare } from "lucide-react";
import { cn } from "@/lib/utils";

/* Centro de ayuda del chat (pestaña "Ayuda"): buscador y preguntas frecuentes reales de la
   plataforma. Al final, el paso a "Habla con nuestro equipo". */

export const HELP_FAQ: { q: string; a: string }[] = [
  {
    q: "¿Cómo conecto mis buzones de correo?",
    a: "Ve a Cuentas de correo → Añadir cuenta. Puedes conectar Gmail, Outlook o cualquier buzón por IMAP/SMTP, uno a uno o muchos a la vez subiendo un CSV (en el mismo diálogo tienes «Descargar plantilla»).",
  },
  {
    q: "¿Qué son el warm-up y el slow ramp?",
    a: "El warm-up calienta cada buzón intercambiando correos con otros buzones reales para que tus envíos lleguen a la bandeja principal; es ilimitado e incluido en todos los planes. El slow ramp, en las opciones de la campaña, empieza con pocos envíos diarios por buzón y los sube solo día a día.",
  },
  {
    q: "¿Cuántos correos puedo enviar al día por buzón?",
    a: "No hay tope de plataforma: cada buzón envía hasta el límite diario que le pongas (15 por defecto). Si el buzón está en warm-up o la campaña tiene slow ramp, manda el valor más bajo de los dos.",
  },
  {
    q: "¿Qué pasa si un contacto está fuera de la oficina?",
    a: "Detectamos la respuesta automática y, si indica la fecha de vuelta, el siguiente correo de la secuencia espera hasta ese día. Puedes activarlo o desactivarlo por campaña en Opciones → «Fuera de oficina: esperar a que vuelva».",
  },
  {
    q: "¿Cómo importo mis leads?",
    a: "Dentro de la campaña, pestaña Leads → Importar CSV. Basta una columna con el email; el resto (nombre, empresa, ciudad…) se convierte en variables para personalizar los correos. Los duplicados y los bloqueados se descartan solos.",
  },
  {
    q: "¿Puedo ver Funnyleads antes de contratar?",
    a: "Sí: te lo enseñamos todo en una llamada, cómo funciona la plataforma por dentro y con leads de tu sector. Después trabajamos con contratos semestrales o anuales; en la llamada vemos cuál te encaja mejor.",
  },
  {
    q: "¿Cuánto cuesta Funnyleads?",
    a: "Starter 26 €/mes, Growth 65 €/mes y Business 420 €/mes (con formación 1:1 incluida), con un 17 % de descuento si pagas al año. Enterprise, a medida: habla con ventas.",
  },
  {
    q: "¿Cómo cancelo mi suscripción?",
    a: "Desde Ajustes → Plan → Cancelar plan. Sigues teniendo acceso hasta el final del periodo que ya has pagado.",
  },
];

/** Las mismas preguntas en inglés (visitantes de la web en inglés), en el mismo orden. */
export const HELP_FAQ_EN: { q: string; a: string }[] = [
  {
    q: "How do I connect my mailboxes?",
    a: "Go to Email accounts → Add account. You can connect Gmail, Outlook or any mailbox via IMAP/SMTP, one by one or many at once by uploading a CSV (you can download a template in the same window).",
  },
  {
    q: "What are warm-up and slow ramp?",
    a: "Warm-up warms each mailbox by exchanging emails with other real mailboxes so your emails reach the primary inbox; it's unlimited and included in every plan. Slow ramp, in the campaign options, starts with a few sends a day per mailbox and raises them on its own day by day.",
  },
  {
    q: "How many emails can I send a day per mailbox?",
    a: "There's no platform cap: each mailbox sends up to the daily limit you set (15 by default). If the mailbox is warming up or the campaign has slow ramp, the lower of the two values applies.",
  },
  {
    q: "What happens if a contact is out of office?",
    a: "We detect the automatic reply and, if it gives a return date, the next email in the sequence waits until that day. You can turn this on or off for each campaign in its options.",
  },
  {
    q: "How do I import my leads?",
    a: "Inside the campaign, Leads tab → Import CSV. All you need is one column with the email; the rest (name, company, city…) become variables to personalise your emails. Duplicates and blocked contacts are removed automatically.",
  },
  {
    q: "Can I see Funnyleads before signing up?",
    a: "Yes: we show you everything on a call, how the platform works inside and with leads from your sector. After that we work with six-month or annual contracts; on the call we'll see which one suits you best.",
  },
  {
    q: "How much does Funnyleads cost?",
    a: "Starter €26/month, Growth €65/month and Business €420/month (with 1:1 training included), with a 17% discount if you pay yearly. Enterprise is tailored to you: talk to sales.",
  },
  {
    q: "How do I cancel my subscription?",
    a: "From Settings → Plan → Cancel plan. You keep access until the end of the period you've already paid for.",
  },
];

const normaliza = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");

export function ChatHelpCenter({ onTalkToTeam, en = false }: { onTalkToTeam: () => void; en?: boolean }) {
  const t = (es: string, ing: string) => (en ? ing : es);
  const [query, setQuery] = useState("");
  const [abierta, setAbierta] = useState<number | null>(null);
  const lista = useMemo(() => {
    const q = normaliza(query.trim());
    return (en ? HELP_FAQ_EN : HELP_FAQ).map((f, i) => ({ ...f, i })).filter((f) => !q || normaliza(f.q + " " + f.a).includes(q));
  }, [query, en]);

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 px-5 pb-3 pt-5">
        <h2 className="text-[22px] font-bold tracking-[-0.02em] text-[#18181B] dark:text-[#EFF1F5]">{t("Centro de ayuda", "Help centre")}</h2>
        <label className="mt-3 flex h-12 items-center gap-2.5 rounded-[14px] border border-[#E1E2EC] dark:border-[#323C52] bg-white dark:bg-[#161B2A] px-4 transition focus-within:border-[#1D33FD] dark:focus-within:border-[#5C6BF5] focus-within:shadow-[0_0_0_4px_rgba(29,51,253,.12)]">
          <Search className="h-[18px] w-[18px] shrink-0 text-[#8A8FA8] dark:text-[#B0B3C4]" aria-hidden="true" />
          <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder={t("Busca tu pregunta…", "Search your question…")} aria-label={t("Buscar en el centro de ayuda", "Search the help centre")}
            className="min-w-0 flex-1 bg-transparent text-[15px] text-[#18181B] dark:text-[#EFF1F5] outline-none placeholder:text-[#8A8FA8] dark:placeholder:text-[#B0B3C4]" />
        </label>
      </div>
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto px-5 pb-5">
        {lista.length === 0 && <p className="py-6 text-center text-sm text-[#71717A] dark:text-[#9FA9C2]">{t("No hay resultados para", "No results for")} «{query}».</p>}
        {lista.map((f) => {
          const on = abierta === f.i;
          return (
            <div key={f.i} className="overflow-hidden rounded-2xl border border-[#ECEAF7] dark:border-[#504979] bg-white dark:bg-[#161B2A]">
              <button type="button" onClick={() => setAbierta(on ? null : f.i)} aria-expanded={on}
                className="flex w-full items-center gap-3 px-4 py-3.5 text-left">
                <span className="flex-1 text-[14.5px] font-semibold leading-snug text-[#18181B] dark:text-[#EFF1F5]">{f.q}</span>
                <ChevronDown className={cn("h-[18px] w-[18px] shrink-0 text-[#6A1BFD] dark:text-[#A67BF7] transition-transform", on && "rotate-180")} aria-hidden="true" />
              </button>
              {on && <p className="px-4 pb-4 text-[14px] leading-relaxed text-[#52525B] dark:text-[#B9C0D2]">{f.a}</p>}
            </div>
          );
        })}
        <div className="mt-3 rounded-2xl border border-[#DCD5FF] dark:border-[#413091] bg-[#F3F1FF] dark:bg-[#241D4E] px-4 py-4 text-center">
          <p className="text-[14px] font-medium text-[#18181B] dark:text-[#EFF1F5]">{t("¿No encuentras lo que buscas?", "Can't find what you're looking for?")}</p>
          <button type="button" onClick={onTalkToTeam}
            className="mt-2 inline-flex items-center gap-2 rounded-[10px] bg-[#1D33FD] px-4 py-2 text-[14px] font-bold text-white transition hover:bg-[#1428E0]">
            <MessageSquare className="h-4 w-4" aria-hidden="true" /> {t("Habla con nuestro equipo", "Talk to our team")}
          </button>
        </div>
      </div>
    </div>
  );
}
