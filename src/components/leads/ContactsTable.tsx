// Tabla de Contactos calcada a la referencia del dueño (15-12-2026): rejilla fina gris,
// cabecera gris con icono de 14 px, filas de 45 px, texto de 14 px, avatar redondo de 24 px,
// barras de puntuación + texto, logo de 20 px, insignia azul de verificación o «?» gris.
import { BarChart3, Layers, Mail, Sparkles, Trash2, User, BadgeCheck } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { CompanyLogo, ContactAvatar } from "@/components/leads/CompanyLogo";
import { LeadScoreCell } from "@/components/leads/LeadScoreCell";
import { companyOf, contactName, scoreLead, titleOf, type LeadActivity } from "@/lib/lead-score";

export type ContactRow = {
  id: string;
  email: string;
  status?: string | null;
  verification_status?: string | null;
  custom_fields?: Record<string, unknown> | null;
  campaigns?: { id: string; name: string }[] | null;
};

type Props = {
  rows: ContactRow[];
  activity: Map<string, Omit<LeadActivity, "lead_id">>;
  selected: Set<string>;
  onToggle: (id: string, on: boolean) => void;
  onToggleAll: () => void;
  onDelete?: (row: ContactRow) => void;
};

const COLS: [string, typeof User, string][] = [
  ["Contacto", User, "w-[24%]"], ["Puntuación", BarChart3, "w-[14%]"], ["Empresa", Layers, "w-[17%]"], ["Email", Mail, "w-[25%]"], ["Introducción del email", Sparkles, ""],
];
const CELL = "h-[45px] border-b border-r border-border/80 px-3 py-0 align-middle";

export function ContactsTable({ rows, activity, selected, onToggle, onToggleAll, onDelete }: Props) {
  const allOn = rows.length > 0 && selected.size === rows.length;
  return (
    <table className="w-full min-w-[900px] border-collapse text-[14px] leading-5 text-foreground">
      <thead>
        <tr>
          <th className="h-9 w-10 border-b border-r border-border/80 px-3 py-0">
            <Checkbox className="h-4 w-4 rounded-[3px] border-border" checked={allOn} onCheckedChange={onToggleAll} aria-label="Seleccionar todos" />
          </th>
          {COLS.map(([label, Icon, w]) => (
            <th key={label} className={`h-9 border-b border-r border-border/80 px-3 py-0 text-left font-normal text-muted-foreground last:border-r-0 ${w}`}>
              <span className="inline-flex items-center gap-2 whitespace-nowrap"><Icon className="h-[14px] w-[14px] text-muted-foreground/60" strokeWidth={2} />{label}</span>
            </th>
          ))}
          {onDelete && <th className="h-9 w-8 border-b border-border/80 px-0 py-0" />}
        </tr>
      </thead>
      <tbody>
        {rows.map((lead) => {
          const c = companyOf(lead);
          const name = contactName(lead);
          const title = titleOf(lead);
          const act = activity.get(lead.id);
          const intro = act?.last_snippet || "";
          const camps = act?.campaign_names || (lead.campaigns || []).map((cp) => cp.name);
          const v = lead.verification_status;
          const hint = [title, camps.length ? `En campaña: ${camps.join(", ")}` : ""].filter(Boolean).join(" · ");
          return (
            <tr key={lead.id} className="group transition-colors hover:bg-muted/40">
              <td className={CELL}>
                <Checkbox className="h-4 w-4 rounded-[3px] border-border" checked={selected.has(lead.id)} aria-label={`Seleccionar ${name}`} onCheckedChange={(on) => onToggle(lead.id, !!on)} />
              </td>
              <td className={CELL}>
                <span className="flex items-center gap-2.5" title={hint || undefined}>
                  <ContactAvatar name={name} size={24} />
                  <span className="truncate font-medium">{name}</span>
                </span>
              </td>
              <td className={CELL}>
                <LeadScoreCell score={act ? scoreLead(lead, act) : null} campaigns={camps} />
              </td>
              <td className={CELL}>
                <span className="flex items-center gap-2" title={c.domain || undefined}>
                  <CompanyLogo name={c.name} domain={c.domain} personal={c.personal} size={20} />
                  <span className={`truncate ${c.personal ? "text-muted-foreground" : ""}`}>{c.name || "—"}</span>
                </span>
              </td>
              <td className={CELL}>
                <span className="flex items-center justify-between gap-2">
                  <span className="truncate">{lead.email}</span>
                  {v === "valid"
                    ? <BadgeCheck className="h-4 w-4 flex-shrink-0 fill-sky-500 text-white" aria-label="Correo verificado" />
                    : <span className={`flex h-4 w-4 flex-shrink-0 items-center justify-center rounded-full text-[10px] font-semibold ${v === "risky" ? "bg-amber-100 text-amber-700" : "bg-muted text-muted-foreground"}`} aria-label={v === "risky" ? "Correo arriesgado" : "Sin verificar"}>{v === "risky" ? "!" : "?"}</span>}
                </span>
              </td>
              <td className={`${CELL} ${onDelete ? "" : "border-r-0"}`}>
                {intro
                  ? <span className="block truncate" title={act?.last_subject ? `${act.last_subject} — ${intro}` : intro}>{intro}</span>
                  : <span className="text-muted-foreground/50">{act ? "—" : ""}</span>}
              </td>
              {onDelete && (
                <td className="h-[45px] border-b border-border/80 px-0 py-0 text-center">
                  <button type="button" className="inline-flex h-7 w-7 items-center justify-center rounded-md text-destructive opacity-0 transition-opacity hover:bg-destructive/10 focus-visible:opacity-100 group-hover:opacity-100"
                    aria-label={`Eliminar el lead ${lead.email}`} title="Eliminar lead" onClick={() => onDelete(lead)}>
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </td>
              )}
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
