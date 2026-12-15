// Tabla de Contactos calcada al diseño del dueño (15-12-2026): cabecera morada con icono, rejilla
// fina, filas de 46 px, avatar redondo de 24 px, barras + píldora de puntuación, logo de 20 px,
// insignia morada de verificación. Las columnas se pueden ocultar (menú «Columnas»).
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

export type ColKey = "contacto" | "puntuacion" | "empresa" | "email" | "intro";
export const COLUMNS: { key: ColKey; label: string; icon: typeof User; width: string; fixed?: boolean }[] = [
  { key: "contacto", label: "Contacto", icon: User, width: "w-[20%]", fixed: true },
  { key: "puntuacion", label: "Puntuación", icon: BarChart3, width: "w-[12%]" },
  { key: "empresa", label: "Empresa", icon: Layers, width: "w-[22%]" },
  { key: "email", label: "Email", icon: Mail, width: "w-[26%]" },
  { key: "intro", label: "Introducción del email", icon: Sparkles, width: "" },
];
export const ALL_COLS: ColKey[] = COLUMNS.map((c) => c.key);

type Props = {
  rows: ContactRow[];
  activity: Map<string, Omit<LeadActivity, "lead_id">>;
  selected: Set<string>;
  visible?: ColKey[];
  onToggle: (id: string, on: boolean) => void;
  onToggleAll: () => void;
  onDelete?: (row: ContactRow) => void;
};

const CELL = "h-[46px] border-b border-r border-border/70 px-4 py-0 align-middle";

export function ContactsTable({ rows, activity, selected, visible = ALL_COLS, onToggle, onToggleAll, onDelete }: Props) {
  const allOn = rows.length > 0 && selected.size === rows.length;
  const cols = COLUMNS.filter((c) => c.fixed || visible.includes(c.key));
  const show = (k: ColKey) => cols.some((c) => c.key === k);
  return (
    <table className="w-full min-w-[900px] border-collapse text-[15px] leading-5 text-foreground">
      <thead>
        <tr className="bg-muted/20">
          <th className="h-11 w-12 border-b border-r border-border/70 px-4 py-0">
            <Checkbox className="h-[18px] w-[18px] rounded-[4px] border-border" checked={allOn} onCheckedChange={onToggleAll} aria-label="Seleccionar todos" />
          </th>
          {cols.map(({ key, label, icon: Icon, width }, i) => (
            <th key={key} className={`h-11 border-b border-r border-border/70 px-4 py-0 text-left font-semibold tracking-[-0.01em] text-primary ${i === cols.length - 1 && !onDelete ? "border-r-0" : ""} ${width}`}>
              <span className="inline-flex items-center gap-2.5 whitespace-nowrap"><Icon className="h-4 w-4 text-primary/70" strokeWidth={2} />{label}</span>
            </th>
          ))}
          {onDelete && <th className="h-11 w-9 border-b border-border/70 px-0 py-0" />}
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
            <tr key={lead.id} className="group transition-colors odd:bg-card even:bg-muted/[0.12] hover:bg-primary/[0.04]">
              <td className={CELL}>
                <Checkbox className="h-[18px] w-[18px] rounded-[4px] border-border" checked={selected.has(lead.id)} aria-label={`Seleccionar ${name}`} onCheckedChange={(on) => onToggle(lead.id, !!on)} />
              </td>
              <td className={CELL}>
                <span className="flex items-center gap-3" title={hint || undefined}>
                  <ContactAvatar name={name} size={26} />
                  <span className="truncate font-semibold tracking-[-0.01em]">{name}</span>
                </span>
              </td>
              {show("puntuacion") && (
                <td className={CELL}>
                  <LeadScoreCell score={act ? scoreLead(lead, act) : null} campaigns={camps} />
                </td>
              )}
              {show("empresa") && (
                <td className={CELL}>
                  <span className="flex items-center gap-2.5" title={c.domain || undefined}>
                    <CompanyLogo name={c.name} domain={c.domain} personal={c.personal} size={22} />
                    <span className={`truncate ${c.personal ? "text-muted-foreground" : ""}`}>{c.name || "—"}</span>
                  </span>
                </td>
              )}
              {show("email") && (
                <td className={CELL}>
                  <span className="flex items-center justify-between gap-2">
                    <span className="truncate">{lead.email}</span>
                    {v === "valid"
                      ? <BadgeCheck className="h-[18px] w-[18px] flex-shrink-0 fill-primary text-white" aria-label="Correo verificado" />
                      : <span className={`flex h-[18px] w-[18px] flex-shrink-0 items-center justify-center rounded-full text-[11px] font-semibold ${v === "risky" ? "bg-amber-100 text-amber-700" : "bg-muted text-muted-foreground"}`} aria-label={v === "risky" ? "Correo arriesgado" : "Sin verificar"}>{v === "risky" ? "!" : "?"}</span>}
                  </span>
                </td>
              )}
              {show("intro") && (
                <td className={`${CELL} ${onDelete ? "" : "border-r-0"}`}>
                  {intro
                    ? <span className="block truncate" title={act?.last_subject ? `${act.last_subject} — ${intro}` : intro}>{intro}</span>
                    : <span className="text-muted-foreground/60">{act ? "—" : ""}</span>}
                </td>
              )}
              {onDelete && (
                <td className="h-[46px] border-b border-border/70 px-0 py-0 text-center">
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
