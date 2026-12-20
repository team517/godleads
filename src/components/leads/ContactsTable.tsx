// Tabla de Listas con el diseño «Resultados» (18-12-2026): cabecera gris clara en mayúsculas,
// rejilla fina, casilla azul, fila marcada en #F7F8FF, avatar de 28 px, logo de 22 px y la píldora
// verde «Verificado». Las columnas se pueden ocultar (menú «Columnas»); el nombre abre la ficha.
import { Trash2 } from "lucide-react";
import { CompanyLogo, ContactAvatar } from "@/components/leads/CompanyLogo";
import { LeadScoreCell } from "@/components/leads/LeadScoreCell";
import { DesignCheck } from "@/components/leads/LeadsChrome";
import { VerifiedPill } from "@/components/leads/LeadDrawer";
import { linkedinOf, locationOf, shortLinkedin } from "@/components/leads/lead-fields";
import { companyOf, contactName, scoreLead, titleOf, type LeadActivity } from "@/lib/lead-score";
import "./leads-diseno.css";

export type ContactRow = {
  id: string;
  email: string;
  status?: string | null;
  verification_status?: string | null;
  custom_fields?: Record<string, unknown> | null;
  campaigns?: { id: string; name: string }[] | null;
};

export type ColKey = "contacto" | "cargo" | "empresa" | "ubicacion" | "email" | "linkedin" | "puntuacion" | "intro";
export const COLUMNS: { key: ColKey; label: string; fixed?: boolean }[] = [
  { key: "contacto", label: "Nombre", fixed: true },
  { key: "cargo", label: "Cargo" },
  { key: "empresa", label: "Empresa" },
  { key: "ubicacion", label: "Ubicación" },
  { key: "email", label: "Email" },
  { key: "linkedin", label: "LinkedIn" },
  { key: "puntuacion", label: "Puntuación" },
  { key: "intro", label: "Introducción del email" },
];
export const ALL_COLS: ColKey[] = COLUMNS.map((c) => c.key);
/** Las del diseño + puntuación; la introducción del email se enciende en «Columnas». */
export const DEFAULT_COLS: ColKey[] = ["contacto", "cargo", "empresa", "ubicacion", "email", "linkedin", "puntuacion"];

type Props = {
  rows: ContactRow[];
  activity: Map<string, Omit<LeadActivity, "lead_id">>;
  selected: Set<string>;
  visible?: ColKey[];
  onToggle: (id: string, on: boolean) => void;
  onToggleAll: () => void;
  onDelete?: (row: ContactRow) => void;
  onOpen?: (row: ContactRow) => void;
};

const muted = <span className="text-[#A1A1AA] dark:text-[#7786A8]">—</span>;

export function ContactsTable({ rows, activity, selected, visible = DEFAULT_COLS, onToggle, onToggleAll, onDelete, onOpen }: Props) {
  const nSel = rows.filter((r) => selected.has(r.id)).length;
  const allOn: boolean | "mixed" = rows.length > 0 && nSel === rows.length ? true : nSel > 0 ? "mixed" : false;
  const cols = COLUMNS.filter((c) => c.fixed || visible.includes(c.key));
  const show = (k: ColKey) => cols.some((c) => c.key === k);
  return (
    <table className="lds-table min-w-[960px]">
      <thead>
        <tr>
          <th className="w-[52px]"><DesignCheck checked={allOn} onChange={() => onToggleAll()} label="Seleccionar todos" /></th>
          {cols.map(({ key, label }) => <th key={key}>{label}</th>)}
          {onDelete && <th className="w-10" aria-label="Acciones" />}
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
          const loc = locationOf(lead);
          const li = linkedinOf(lead);
          const on = selected.has(lead.id);
          return (
            <tr key={lead.id} data-selected={on} className="group">
              <td><DesignCheck checked={on} onChange={(v) => onToggle(lead.id, v)} label={`Seleccionar ${name}`} /></td>
              <td className="max-w-[260px]">
                <button type="button" onClick={() => onOpen?.(lead)} className="flex max-w-full items-center gap-2.5 text-left hover:text-[#1D33FD] dark:hover:text-[#7B87F7]" title={camps.length ? `En campaña: ${camps.join(", ")}` : undefined}>
                  <ContactAvatar name={name} size={28} />
                  <span className="truncate">{name}</span>
                </button>
              </td>
              {show("cargo") && <td className="max-w-[220px] truncate">{title || muted}</td>}
              {show("empresa") && (
                <td className="max-w-[220px]">
                  <span className="flex items-center gap-2.5" title={c.domain || undefined}>
                    <CompanyLogo name={c.name} domain={c.domain} personal={c.personal} size={22} />
                    <span className={`truncate ${c.personal ? "text-[#71717A] dark:text-[#9FA9C2]" : ""}`}>{c.name || "—"}</span>
                  </span>
                </td>
              )}
              {show("ubicacion") && <td className="max-w-[200px] truncate text-[#3F3F46] dark:text-[#C9CFDD]">{loc || muted}</td>}
              {show("email") && (
                <td className="max-w-[300px]">
                  <span className="inline-flex max-w-full items-center gap-1.5 text-[#3F3F46] dark:text-[#C9CFDD]">
                    <span className="truncate">{lead.email}</span>
                    <VerifiedPill v={lead.verification_status} />
                  </span>
                </td>
              )}
              {show("linkedin") && (
                <td className="max-w-[240px] truncate">
                  {li ? <a href={li} target="_blank" rel="noopener noreferrer" className="text-[#3F3F46] dark:text-[#C9CFDD] underline decoration-[#A1A1AA] dark:decoration-[#7786A8] underline-offset-2 hover:text-[#1D33FD] dark:hover:text-[#7B87F7]">{shortLinkedin(li)}</a> : muted}
                </td>
              )}
              {show("puntuacion") && <td><LeadScoreCell score={act ? scoreLead(lead, act) : null} campaigns={camps} /></td>}
              {show("intro") && (
                <td className="max-w-[320px] truncate text-[#3F3F46] dark:text-[#C9CFDD]">
                  {intro ? <span title={act?.last_subject ? `${act.last_subject} — ${intro}` : intro}>{intro}</span> : <span className="text-[#A1A1AA] dark:text-[#7786A8]">{act ? "—" : ""}</span>}
                </td>
              )}
              {onDelete && (
                <td className="w-10 !px-1 text-center">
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
